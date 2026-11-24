#include "features/buysell/wallet/chain/others/SolanaChain.h"

#include <map>
#include <mutex>
#include <set>

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;

constexpr int64_t kGoneAfterMs = 3 * 60 * 1000;
constexpr size_t kMaxSeen = 50000;
constexpr size_t kMaxTokenAccounts = 4;
constexpr int kSignatures = 8;

const std::string kTokenProgram = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

std::mutex mutex;
std::set<std::string> seen;

drogon::Task<Json::Value> ask(ChainHttp &http, Network network, std::string method, Json::Value params)
{
    Json::Value body;
    body["jsonrpc"] = "2.0";
    body["id"] = 1;
    body["method"] = method;
    body["params"] = params;
    const auto reply = co_await http.postJson(network.hosts.front(), "/", body);
    if (reply.isMember("error"))
    {
        LOG_WARN << "Solana " << method << ": " << reply["error"]["message"].asString();
        throw ChainUnavailable();
    }
    co_return reply["result"];
}

Json::Value confirmed()
{
    Json::Value options;
    options["commitment"] = "confirmed";
    return options;
}

Json::Value with(const std::string &first, Json::Value second)
{
    Json::Value params(Json::arrayValue);
    params.append(first);
    params.append(second);
    return params;
}

Json::Value tokenParams(const std::string &owner, const char *filter, const std::string &value)
{
    Json::Value wanted;
    wanted[filter] = value;
    auto options = confirmed();
    options["encoding"] = "jsonParsed";
    auto params = with(owner, wanted);
    params.append(options);
    return params;
}

const Json::Value &tokenInfo(const Json::Value &item)
{
    return item["account"]["data"]["parsed"]["info"];
}

std::string unitsSum(const std::string &a, const std::string &b)
{
    return unitsToText(unitsOf(a) + unitsOf(b));
}

struct Delta
{
    std::string symbol;
    __int128 change = 0;
    std::string peer;
};

std::map<std::string, Delta> tokenDeltas(const Network &network, const Json::Value &meta, const std::string &owner)
{
    std::map<std::string, std::map<std::string, __int128>> changes;
    for (const char *part : {"postTokenBalances", "preTokenBalances"})
    {
        const __int128 sign = part[1] == 'o' ? 1 : -1;
        for (const auto &item : meta[part])
            changes[item["mint"].asString()][item["owner"].asString()] +=
                sign * static_cast<__int128>(unitsOf(numberText(item["uiTokenAmount"]["amount"])));
    }
    std::map<std::string, Delta> deltas;
    for (const auto &[mint, owners] : changes)
    {
        const auto *coin = coinByContract(network.chainId, mint);
        const auto mine = owners.find(owner);
        if (!coin || mine == owners.end() || mine->second == 0)
            continue;
        Delta delta{coin->symbol, mine->second, ""};
        for (const auto &[other, change] : owners)
        {
            if (other != owner && change != 0 && (change > 0) != (delta.change > 0))
                delta.peer = other;
        }
        deltas[mint] = delta;
    }
    return deltas;
}

std::string keyAt(const Json::Value &keys, Json::ArrayIndex index)
{
    return keys[index].isObject() ? keys[index]["pubkey"].asString() : keys[index].asString();
}

Delta nativeDelta(const Network &network, const Json::Value &transaction, const std::string &owner)
{
    const auto &keys = transaction["transaction"]["message"]["accountKeys"];
    const auto &meta = transaction["meta"];
    Delta delta{network.native, 0, ""};
    for (Json::ArrayIndex i = 0; i < keys.size(); ++i)
    {
        if (keyAt(keys, i) != owner)
            continue;
        delta.change = static_cast<__int128>(numberOf(meta["postBalances"][i])) - numberOf(meta["preBalances"][i]);
        if (i == 0)
            delta.change += numberOf(meta["fee"]);
    }
    for (Json::ArrayIndex i = 0; i < keys.size(); ++i)
    {
        const auto change = static_cast<__int128>(numberOf(meta["postBalances"][i])) - numberOf(meta["preBalances"][i]);
        if (keyAt(keys, i) != owner && change != 0 && (change > 0) != (delta.change > 0) && delta.peer.empty())
            delta.peer = keyAt(keys, i);
    }
    return delta;
}

void addDelta(std::vector<Movement> *found, const Network &network, const Delta &delta, const std::string &hash, int64_t index, int64_t at)
{
    if (delta.change == 0)
        return;
    const bool incoming = delta.change > 0;
    found->push_back(otherMovement(network,
                                   incoming,
                                   hash,
                                   index,
                                   delta.symbol,
                                   delta.peer,
                                   unitsToText(static_cast<unsigned __int128>(incoming ? delta.change : -delta.change)),
                                   at));
}
}

drogon::Task<Json::Value> SolanaChain::balances(Network network, std::string address)
{
    const auto native = co_await ask(http_, network, "getBalance", with(address, confirmed()));
    const auto tokens = co_await ask(http_, network, "getTokenAccountsByOwner", tokenParams(address, "programId", kTokenProgram));
    Json::Value reply;
    reply["coins"][network.native] = numberText(native["value"]);
    reply["tokens"] = Json::Value(Json::arrayValue);
    for (const auto &coin : coinsOf(network.chainId))
    {
        if (!coin.contract.empty())
            reply["coins"][coin.symbol] = "0";
    }
    for (const auto &item : tokens["value"])
    {
        const auto &info = tokenInfo(item);
        const auto mint = info["mint"].asString();
        const auto amount = numberText(info["tokenAmount"]["amount"]);
        const auto *coin = coinByContract(network.chainId, mint);
        if (coin)
            reply["coins"][coin->symbol] = unitsSum(reply["coins"].get(coin->symbol, "0").asString(), amount);
        else if (amount != "0")
        {
            auto token = otherToken(mint, amount);
            token["decimals"] = info["tokenAmount"]["decimals"];
            reply["tokens"].append(token);
        }
    }
    co_return reply;
}

drogon::Task<Json::Value> SolanaChain::quote(Network network, OtherOrder order)
{
    Json::Value latest(Json::arrayValue);
    latest.append(confirmed());
    const auto block = co_await ask(http_, network, "getLatestBlockhash", latest);
    auto options = confirmed();
    options["encoding"] = "base64";
    const auto target = co_await ask(http_, network, "getAccountInfo", with(order.recipient, options));
    Json::Value size(Json::arrayValue);
    size.append(0);
    const auto rent = co_await ask(http_, network, "getMinimumBalanceForRentExemption", size);
    if (target["value"].isObject() && target["value"]["owner"].asString() == kTokenProgram)
        throw ApiError(drogon::k400BadRequest, "invalid_address", "This is a token account, not a wallet address");

    Json::Value reply;
    reply["blockhash"] = block["value"]["blockhash"].asString();
    reply["rent"] = numberText(rent);
    reply["newAccount"] = !target["value"].isObject();
    reply["tokenAccounts"] = Json::Value(Json::arrayValue);
    reply["ownAccounts"] = Json::Value(Json::arrayValue);
    if (order.coin.contract.empty())
        co_return reply;

    Json::Value tokenSize(Json::arrayValue);
    tokenSize.append(165);
    const auto tokenRent = co_await ask(http_, network, "getMinimumBalanceForRentExemption", tokenSize);
    reply["tokenRent"] = numberText(tokenRent);
    const auto theirs = co_await ask(http_, network, "getTokenAccountsByOwner", tokenParams(order.recipient, "mint", order.coin.contract));
    for (const auto &item : theirs["value"])
        reply["tokenAccounts"].append(item["pubkey"].asString());
    const auto own = co_await ask(http_, network, "getTokenAccountsByOwner", tokenParams(order.from, "mint", order.coin.contract));
    for (const auto &item : own["value"])
    {
        Json::Value account;
        account["address"] = item["pubkey"].asString();
        account["amount"] = numberText(tokenInfo(item)["tokenAmount"]["amount"]);
        reply["ownAccounts"].append(account);
    }
    co_return reply;
}

drogon::Task<> SolanaChain::send(Network network, std::string raw)
{
    Json::Value options;
    options["encoding"] = "base58";
    options["preflightCommitment"] = "confirmed";
    Json::Value body;
    body["jsonrpc"] = "2.0";
    body["id"] = 1;
    body["method"] = "sendTransaction";
    body["params"] = with(raw, options);
    const auto reply = co_await http_.postJson(network.hosts.front(), "/", body);
    if (!reply.isMember("error"))
        co_return;
    const auto message = reply["error"]["message"].asString();
    if (message.find("already been processed") != std::string::npos)
        co_return;
    if (numberOf(reply["error"]["code"]) == -32002 || numberOf(reply["error"]["code"]) == -32003)
        throw TransferRejected(message);
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> SolanaChain::status(Network network, std::string hash, int64_t ageMs)
{
    Json::Value hashes(Json::arrayValue);
    hashes.append(hash);
    Json::Value options;
    options["searchTransactionHistory"] = true;
    Json::Value params(Json::arrayValue);
    params.append(hashes);
    params.append(options);
    const auto result = co_await ask(http_, network, "getSignatureStatuses", params);
    const auto &item = result["value"][0];
    if (!item.isObject())
        co_return OtherStatus{ageMs > kGoneAfterMs ? "failed" : "pending", ""};
    if (!item["err"].isNull())
        co_return OtherStatus{"failed", ""};
    const auto level = item["confirmationStatus"].asString();
    co_return OtherStatus{level == "confirmed" || level == "finalized" ? "done" : "pending", ""};
}

drogon::Task<std::vector<Movement>> SolanaChain::recent(Network network, std::string address)
{
    std::vector<std::string> accounts = {address};
    const auto tokens = co_await ask(http_, network, "getTokenAccountsByOwner", tokenParams(address, "programId", kTokenProgram));
    for (const auto &item : tokens["value"])
    {
        if (coinByContract(network.chainId, tokenInfo(item)["mint"].asString()) && accounts.size() <= kMaxTokenAccounts)
            accounts.push_back(item["pubkey"].asString());
    }
    std::set<std::string> hashes;
    for (const auto &account : accounts)
    {
        auto options = confirmed();
        options["limit"] = kSignatures;
        const auto list = co_await ask(http_, network, "getSignaturesForAddress", with(account, options));
        for (const auto &item : list)
        {
            if (item["err"].isNull())
                hashes.insert(item["signature"].asString());
        }
    }
    std::vector<Movement> found;
    for (const auto &hash : hashes)
    {
        const auto key = address + hash;
        {
            std::lock_guard lock(mutex);
            if (seen.contains(key))
                continue;
        }
        auto options = confirmed();
        options["encoding"] = "jsonParsed";
        options["maxSupportedTransactionVersion"] = 0;
        const auto transaction = co_await ask(http_, network, "getTransaction", with(hash, options));
        if (!transaction.isObject())
            continue;
        const auto at = numberOf(transaction["blockTime"]) * 1000;
        const auto deltas = tokenDeltas(network, transaction["meta"], address);
        int64_t index = 1;
        for (const auto &[mint, delta] : deltas)
            addDelta(&found, network, delta, hash, index++, at);
        if (deltas.empty())
            addDelta(&found, network, nativeDelta(network, transaction, address), hash, 0, at);
        std::lock_guard lock(mutex);
        if (seen.size() > kMaxSeen)
            seen.clear();
        seen.insert(key);
    }
    co_return found;
}
}
