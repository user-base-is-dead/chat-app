#include "features/buysell/wallet/chain/others/TronChain.h"

#include <algorithm>
#include <map>
#include <mutex>

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/others/AddressCode.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;

constexpr int64_t kGoneAfterMs = 10 * 60 * 1000;
constexpr int64_t kTokensEveryMs = 60 * 1000;
constexpr size_t kMaxRemembered = 5000;

struct KnownTokens
{
    int64_t askedAt = 0;
    Json::Value list = Json::Value(Json::arrayValue);
};

std::mutex tokensMutex;
std::map<std::string, KnownTokens> knownTokens;

drogon::Task<Json::Value> askNode(ChainHttp &http, Network network, std::string path, Json::Value body)
{
    for (auto host = network.hosts.rbegin(); host != network.hosts.rend(); ++host)
    {
        try
        {
            co_return co_await http.postJson(*host, path, body);
        }
        catch (const ChainUnavailable &)
        {
            LOG_WARN << "Tron node did not answer " << *host;
        }
    }
    throw ChainUnavailable();
}

drogon::Task<Json::Value> heldTokens(ChainHttp &http, Network network, std::string address)
{
    const auto key = network.hosts.front() + address;
    Json::Value known;
    {
        std::lock_guard lock(tokensMutex);
        if (knownTokens.size() > kMaxRemembered)
            knownTokens.clear();
        auto &entry = knownTokens[key];
        known = entry.list;
        if (nowMs() - entry.askedAt < kTokensEveryMs)
            co_return known;
        entry.askedAt = nowMs();
    }
    try
    {
        const auto account = co_await http.getJson(network.hosts.front(), "/v1/accounts/" + address);
        const auto &data = account["data"];
        known = data.isArray() && !data.empty() && data[0]["trc20"].isArray() ? data[0]["trc20"] : Json::Value(Json::arrayValue);
        std::lock_guard lock(tokensMutex);
        knownTokens[key].list = known;
    }
    catch (const ChainUnavailable &)
    {
        LOG_WARN << "Tron token list is not reachable";
    }
    co_return known;
}

std::string hexWord(const std::string &amount)
{
    auto value = unitsOf(amount);
    std::string text;
    while (value > 0)
    {
        text.insert(text.begin(), "0123456789abcdef"[static_cast<int>(value % 16)]);
        value /= 16;
    }
    return std::string(64 - text.size(), '0') + text;
}

std::string wordToText(const std::string &word)
{
    const auto value = hexToUnits("0x" + word.substr(0, 64));
    return value ? unitsToText(*value) : "0";
}

Json::Value constantCall(const std::string &owner, const std::string &contract, const std::string &selector, const std::string &parameter)
{
    Json::Value body;
    body["owner_address"] = owner;
    body["contract_address"] = contract;
    body["function_selector"] = selector;
    body["parameter"] = parameter;
    body["visible"] = true;
    return body;
}

Json::Value addressBody(const std::string &address)
{
    Json::Value body;
    body["address"] = address;
    body["visible"] = true;
    return body;
}

int64_t spare(const Json::Value &resource, const char *limit, const char *used)
{
    const auto left = numberOf(resource[limit]) - numberOf(resource[used]);
    return left > 0 ? left : 0;
}
}

drogon::Task<Json::Value> TronChain::balances(Network network, std::string address)
{
    const auto account = co_await askNode(http_, network, "/wallet/getaccount", addressBody(address));
    if (!account.isObject() || account.isMember("Error"))
        throw ChainUnavailable();
    Json::Value reply;
    reply["coins"][network.native] = numberText(account["balance"]);
    reply["tokens"] = Json::Value(Json::arrayValue);
    for (const auto &coin : coinsOf(network.chainId))
    {
        if (coin.contract.empty())
            continue;
        const auto result = co_await askNode(
            http_, network, "/wallet/triggerconstantcontract", constantCall(address, coin.contract, "balanceOf(address)", tronWord(address)));
        const auto word = result["constant_result"].isArray() && !result["constant_result"].empty()
                              ? result["constant_result"][0].asString()
                              : std::string();
        if (word.size() < 64)
            throw ChainUnavailable();
        reply["coins"][coin.symbol] = wordToText(word);
    }
    const auto held = co_await heldTokens(http_, network, address);
    for (const auto &entry : held)
    {
        for (const auto &contract : entry.getMemberNames())
        {
            const auto *coin = coinByContract(network.chainId, contract);
            if (coin && !reply["coins"].isMember(coin->symbol))
                reply["coins"][coin->symbol] = numberText(entry[contract]);
            else if (!coin)
                reply["tokens"].append(otherToken(contract, numberText(entry[contract])));
        }
    }
    co_return reply;
}

drogon::Task<Json::Value> TronChain::quote(Network network, OtherOrder order)
{
    const auto block = co_await askNode(http_, network, "/wallet/getnowblock", Json::Value(Json::objectValue));
    const auto parameters = co_await askNode(http_, network, "/wallet/getchainparameters", Json::Value(Json::objectValue));
    const auto resource = co_await askNode(http_, network, "/wallet/getaccountresource", addressBody(order.from));
    const auto recipient = co_await askNode(http_, network, "/wallet/getaccount", addressBody(order.recipient));
    const auto &raw = block["block_header"]["raw_data"];
    if (!raw.isObject())
        throw ChainUnavailable();

    std::map<std::string, int64_t> prices;
    for (const auto &item : parameters["chainParameter"])
        prices[item["key"].asString()] = numberOf(item["value"]);

    Json::Value reply;
    reply["block"]["timestamp"] = numberText(raw["timestamp"]);
    reply["block"]["txTrieRoot"] = raw["txTrieRoot"].asString();
    reply["block"]["parentHash"] = raw["parentHash"].asString();
    reply["block"]["number"] = numberText(raw["number"]);
    reply["block"]["witnessAddress"] = raw["witness_address"].asString();
    reply["block"]["version"] = raw["version"].asInt();
    reply["bandwidthPrice"] = static_cast<Json::Int64>(prices["getTransactionFee"]);
    reply["energyPrice"] = static_cast<Json::Int64>(prices["getEnergyFee"]);
    reply["bandwidth"] = static_cast<Json::Int64>(std::max(spare(resource, "freeNetLimit", "freeNetUsed"), spare(resource, "NetLimit", "NetUsed")));
    reply["spareEnergy"] = static_cast<Json::Int64>(spare(resource, "EnergyLimit", "EnergyUsed"));
    reply["newAccountFee"] = static_cast<Json::Int64>(
        recipient.empty() ? prices["getCreateNewAccountFeeInSystemContract"] + prices["getCreateAccountFee"] : 0);
    reply["memoFee"] = static_cast<Json::Int64>(prices["getMemoFee"]);
    reply["energy"] = 0;
    if (order.coin.contract.empty())
        co_return reply;

    const auto result = co_await askNode(
        http_,
        network,
        "/wallet/triggerconstantcontract",
        constantCall(order.from, order.coin.contract, "transfer(address,uint256)", tronWord(order.recipient) + hexWord(order.amount)));
    const auto &ret = result["transaction"]["ret"];
    if (!result["result"]["result"].asBool() || (ret.isArray() && !ret.empty() && ret[0]["ret"].asString() == "FAILED"))
        throw ApiError(drogon::k409Conflict, "transfer_rejected", "Not enough " + order.coin.symbol + " for this transfer");
    reply["energy"] = static_cast<Json::Int64>(numberOf(result["energy_used"]));
    co_return reply;
}

drogon::Task<> TronChain::send(Network network, std::string raw)
{
    for (const auto &host : network.hosts)
    {
        HttpReply reply;
        try
        {
            reply = co_await http_.post(host, "/wallet/broadcasttransaction", raw);
        }
        catch (const ChainUnavailable &)
        {
            continue;
        }
        if (reply.status != 200 || !reply.json.isObject())
            continue;
        if (reply.json["result"].asBool() || reply.json["code"].asString() == "DUP_TRANSACTION_ERROR")
            co_return;
        throw TransferRejected(reply.json["code"].asString());
    }
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> TronChain::status(Network network, std::string hash, int64_t ageMs)
{
    Json::Value body;
    body["value"] = hash;
    const auto info = co_await askNode(http_, network, "/wallet/gettransactioninfobyid", body);
    if (info.isMember("blockNumber"))
        co_return OtherStatus{info["result"].asString() == "FAILED" ? "failed" : "done", ""};
    co_return OtherStatus{ageMs > kGoneAfterMs ? "failed" : "pending", ""};
}

drogon::Task<std::vector<Movement>> TronChain::recent(Network network, std::string address)
{
    auto tokens = co_await historyPage(network, address, true, "");
    auto native = co_await historyPage(network, address, false, "");
    tokens.movements.insert(tokens.movements.end(), native.movements.begin(), native.movements.end());
    co_return tokens.movements;
}

drogon::Task<TronHistoryPage> TronChain::historyPage(Network network, std::string address, bool tokens, std::string cursor)
{
    const auto path = "/v1/accounts/" + address + "/transactions" + (tokens ? "/trc20" : "") +
                      "?limit=200&only_confirmed=true&order_by=block_timestamp,desc" +
                      (cursor.empty() ? "" : "&fingerprint=" + queryValue(cursor));
    const auto reply = co_await http_.getJson(network.hosts.front(), path);
    if (!reply["success"].asBool() || !reply["data"].isArray())
        throw ChainUnavailable();
    TronHistoryPage page{{}, reply["meta"]["fingerprint"].asString()};
    for (const auto &item : reply["data"])
    {
        const auto at = numberOf(item["block_timestamp"]);
        if (at <= 0)
            continue;
        if (tokens)
        {
            const auto *coin = coinByContract(network.chainId, item["token_info"]["address"].asString());
            const auto hash = item["transaction_id"].asString();
            const auto from = item["from"].asString();
            const auto to = item["to"].asString();
            const auto amount = numberText(item["value"]);
            if (!coin || item["type"].asString() != "Transfer" || amount == "0" ||
                !isHexText("0x" + hash, 66, 66) || (from != address && to != address))
                continue;
            const bool incoming = to == address;
            page.movements.push_back(otherMovement(network, incoming, hash, 0, coin->symbol, incoming ? from : to, amount, at));
            continue;
        }
        const auto &contract = item["raw_data"]["contract"][0];
        if (contract["type"].asString() != "TransferContract" || item["ret"][0]["contractRet"].asString() != "SUCCESS")
            continue;
        const auto &value = contract["parameter"]["value"];
        const auto from = tronFromHex(value["owner_address"].asString());
        const auto to = tronFromHex(value["to_address"].asString());
        const auto hash = item["txID"].asString();
        const auto amount = numberText(value["amount"]);
        if (from.empty() || to.empty() || amount == "0" || !isHexText("0x" + hash, 66, 66) || (from != address && to != address))
            continue;
        const bool incoming = to == address;
        page.movements.push_back(otherMovement(network, incoming, hash, 0, network.native, incoming ? from : to, amount, at));
    }
    co_return page;
}
}
