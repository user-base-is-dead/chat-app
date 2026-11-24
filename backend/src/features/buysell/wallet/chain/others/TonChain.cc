#include "features/buysell/wallet/chain/others/TonChain.h"

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/ListedTokens.h"
#include "features/buysell/wallet/chain/others/AddressCode.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;

constexpr int64_t kGoneAfterMs = 12 * 60 * 1000;

const std::string kJettonSend = "0x0f8a7ea5";
const std::string kJettonNotice = "0x7362d09c";
const std::string kJettonRest = "0xd53276db";

std::string friendly(const Json::Value &reply, const std::string &raw)
{
    const auto &entry = reply["address_book"][raw];
    return entry["user_friendly"].isString() ? entry["user_friendly"].asString() : raw;
}

const Coin *jettonOf(int chainId, const std::string &raw)
{
    for (const auto &coin : coinsOf(chainId))
    {
        if (!coin.contract.empty() && tonRaw(coin.contract) == lowerText(raw))
            return findCoin(chainId, coin.symbol);
    }
    const auto *token = listedToken(chainId, raw);
    return token ? &token->coin : nullptr;
}

drogon::Task<std::string> jettonWallet(ChainHttp &http, Network network, std::string owner, std::string contract)
{
    const auto reply = co_await http.getJson(
        network.hosts.front(), "/jetton/wallets?owner_address=" + queryValue(owner) + "&jetton_address=" + queryValue(contract) + "&limit=1");
    const auto &list = reply["jetton_wallets"];
    co_return list.isArray() && !list.empty() ? friendly(reply, list[0]["address"].asString()) : std::string();
}
}

drogon::Task<Json::Value> TonChain::balances(Network network, std::string address)
{
    const auto account = co_await http_.getJson(network.hosts.front(), "/addressInformation?address=" + queryValue(address));
    const auto jettons = co_await http_.getJson(
        network.hosts.front(), "/jetton/wallets?owner_address=" + queryValue(address) + "&exclude_zero_balance=true&limit=50");
    Json::Value reply;
    reply["coins"][network.native] = numberText(account["balance"]);
    reply["tokens"] = Json::Value(Json::arrayValue);
    for (const auto &coin : coinsOf(network.chainId))
    {
        if (!coin.contract.empty())
            reply["coins"][coin.symbol] = "0";
    }
    for (const auto &item : jettons["jetton_wallets"])
    {
        const auto raw = item["jetton"].asString();
        const auto *coin = jettonOf(network.chainId, raw);
        if (coin)
            reply["coins"][coin->symbol] = numberText(item["balance"]);
        else
            reply["tokens"].append(otherToken(friendly(jettons, raw), numberText(item["balance"])));
    }
    co_return reply;
}

drogon::Task<Json::Value> TonChain::quote(Network network, OtherOrder order)
{
    const auto host = network.hosts.front();
    const auto own = co_await http_.get(host, "/walletInformation?address=" + queryValue(order.from));
    if (own.status != 200 && own.status != 404 && own.status != 409)
        throw ChainUnavailable();
    const auto target = co_await http_.getJson(host, "/addressInformation?address=" + queryValue(order.recipient));
    Json::Value reply;
    reply["seqno"] = static_cast<Json::Int64>(own.status == 200 ? numberOf(own.json["seqno"]) : 0);
    reply["active"] = target["status"].asString() == "active";
    reply["jettonWallet"] = "";
    if (!order.coin.contract.empty())
    {
        const auto wallet = co_await jettonWallet(http_, network, order.from, order.coin.contract);
        if (wallet.empty())
            throw ApiError(drogon::k409Conflict, "transfer_rejected", "Not enough " + order.coin.symbol + " for this transfer");
        reply["jettonWallet"] = wallet;
    }
    co_return reply;
}

drogon::Task<> TonChain::send(Network network, std::string raw)
{
    Json::Value body;
    body["boc"] = raw;
    const auto reply = co_await http_.post(network.hosts.front(), "/message", compactJson(body));
    if (reply.status == 200)
        co_return;
    if (reply.status >= 400 && reply.status < 500)
        throw TransferRejected(reply.text.substr(0, 200));
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> TonChain::status(Network network, std::string hash, int64_t ageMs)
{
    const auto reply = co_await http_.get(network.hosts.front(), "/transactionsByMessage?direction=in&limit=1&msg_hash=" + queryValue(hash));
    const auto &list = reply.json["transactions"];
    if (reply.status != 200 || !list.isArray() || list.empty())
        co_return OtherStatus{ageMs > kGoneAfterMs ? "failed" : "pending", ""};
    const auto &details = list[0]["description"];
    const bool good = !details["aborted"].asBool() && details["compute_ph"]["success"].asBool() && details["action"]["success"].asBool();
    co_return OtherStatus{good ? "done" : "failed", list[0]["hash"].asString()};
}

drogon::Task<std::vector<Movement>> TonChain::recent(Network network, std::string address)
{
    const auto host = network.hosts.front();
    const auto own = tonRaw(address);
    std::vector<Movement> found;
    const auto plain = co_await http_.getJson(host, "/transactions?limit=25&sort=desc&account=" + queryValue(address));
    for (const auto &item : plain["transactions"])
    {
        const auto at = numberOf(item["now"]) * 1000;
        const auto &received = item["in_msg"];
        const auto opcode = received["opcode"].asString();
        if (received["source"].isString() && !received["source"].asString().empty() && numberText(received["value"]) != "0" &&
            !received["bounced"].asBool() && opcode != kJettonNotice && opcode != kJettonRest)
            found.push_back(otherMovement(network,
                                          true,
                                          item["hash"].asString(),
                                          0,
                                          network.native,
                                          friendly(plain, received["source"].asString()),
                                          numberText(received["value"]),
                                          at));
        int64_t index = 1;
        for (const auto &sent : item["out_msgs"])
        {
            ++index;
            if (sent["opcode"].asString() == kJettonSend || numberText(sent["value"]) == "0")
                continue;
            found.push_back(otherMovement(network,
                                          false,
                                          item["hash"].asString(),
                                          index,
                                          network.native,
                                          friendly(plain, sent["destination"].asString()),
                                          numberText(sent["value"]),
                                          at));
        }
    }
    const auto jettons = co_await http_.getJson(host, "/jetton/transfers?limit=25&sort=desc&owner_address=" + queryValue(address));
    for (const auto &item : jettons["jetton_transfers"])
    {
        const auto *coin = jettonOf(network.chainId, item["jetton_master"].asString());
        if (!coin || item["transaction_aborted"].asBool() || numberText(item["amount"]) == "0")
            continue;
        const bool incoming = lowerText(item["destination"].asString()) == own;
        const auto hash = item["trace_id"].isString() ? item["trace_id"].asString() : item["transaction_hash"].asString();
        found.push_back(otherMovement(network,
                                      incoming,
                                      hash,
                                      100,
                                      coin->symbol,
                                      friendly(jettons, item[incoming ? "source" : "destination"].asString()),
                                      numberText(item["amount"]),
                                      numberOf(item["transaction_now"]) * 1000));
    }
    co_return found;
}
}
