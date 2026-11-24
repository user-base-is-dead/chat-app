#include "features/buysell/wallet/chain/others/SuiChain.h"

#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"

namespace features::buysell::wallet
{
namespace
{
constexpr int64_t kGoneAfterMs = 6 * 60 * 1000;

const std::string kCoin = "0x2::sui::SUI";

drogon::Task<Json::Value> ask(ChainHttp &http, Network network, std::string query)
{
    Json::Value body;
    body["query"] = query;
    const auto reply = co_await http.postJson(network.hosts.front(), "/graphql", body);
    if (!reply["data"].isObject())
        throw ChainUnavailable();
    co_return reply["data"];
}
}

drogon::Task<Json::Value> SuiChain::balances(Network network, std::string address)
{
    const auto data = co_await ask(http_, network, "{ address(address:\"" + address + "\"){ balance(coinType:\"" + kCoin + "\"){ totalBalance } } }");
    Json::Value out;
    const auto &balance = data["address"]["balance"];
    out["coins"][network.native] = balance.isObject() ? numberText(balance["totalBalance"]) : "0";
    co_return out;
}

drogon::Task<Json::Value> SuiChain::quote(Network network, OtherOrder order)
{
    const auto data = co_await ask(http_,
                                   network,
                                   "{ epoch { referenceGasPrice } address(address:\"" + order.from +
                                       "\"){ objects(first:50, filter:{type:\"0x2::coin::Coin<" + kCoin +
                                       ">\"}){ nodes { address version digest contents { json } } } } }");
    Json::Value out;
    out["gasPrice"] = numberText(data["epoch"]["referenceGasPrice"]);
    out["coins"] = Json::Value(Json::arrayValue);
    for (const auto &node : data["address"]["objects"]["nodes"])
    {
        Json::Value coin;
        coin["id"] = node["address"].asString();
        coin["version"] = numberText(node["version"]);
        coin["digest"] = node["digest"].asString();
        coin["amount"] = numberText(node["contents"]["json"]["balance"]);
        out["coins"].append(coin);
    }
    co_return out;
}

drogon::Task<> SuiChain::send(Network network, std::string raw)
{
    const auto split = raw.find('|');
    if (split == std::string::npos || raw.find('"') != std::string::npos)
        throw TransferRejected("format");
    Json::Value body;
    body["query"] = "mutation($tx:Base64!,$sig:[Base64!]!){ executeTransaction(transactionDataBcs:$tx,signatures:$sig){ effects { status digest } } }";
    body["variables"]["tx"] = raw.substr(0, split);
    body["variables"]["sig"].append(raw.substr(split + 1));
    const auto reply = co_await http_.postJson(network.hosts.front(), "/graphql", body);
    if (reply["data"]["executeTransaction"]["effects"].isObject())
        co_return;
    const auto refused = compactJson(reply["errors"]).substr(0, 300);
    if (refused.find("BAD_USER_INPUT") != std::string::npos)
        throw TransferRejected(refused);
    LOG_WARN << "Sui did not confirm a transfer: " << refused;
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> SuiChain::status(Network network, std::string hash, int64_t ageMs)
{
    const auto data = co_await ask(http_, network, "{ transaction(digest:\"" + hash + "\"){ effects { status } } }");
    const auto &effects = data["transaction"]["effects"];
    if (effects.isObject())
        co_return OtherStatus{effects["status"].asString() == "SUCCESS" ? "done" : "failed", ""};
    co_return OtherStatus{ageMs > kGoneAfterMs ? "failed" : "pending", ""};
}

drogon::Task<std::vector<Movement>> SuiChain::recent(Network network, std::string address)
{
    const auto data = co_await ask(http_,
                                   network,
                                   "{ address(address:\"" + address +
                                       "\"){ transactions(last:20, relation: AFFECTED){ nodes { digest sender { address } effects { status timestamp "
                                       "balanceChanges { nodes { owner { address } amount coinType { repr } } } } } } } }");
    std::vector<Movement> found;
    for (const auto &item : data["address"]["transactions"]["nodes"])
    {
        const auto &effects = item["effects"];
        const auto sender = item["sender"]["address"].asString();
        const bool incoming = sender != address;
        if (effects["status"].asString() != "SUCCESS")
            continue;
        int64_t index = 0;
        for (const auto &change : effects["balanceChanges"]["nodes"])
        {
            ++index;
            const auto owner = change["owner"]["address"].asString();
            const auto amount = change["amount"].asString();
            const bool mine = owner == address;
            if (change["coinType"]["repr"].asString().find("::sui::SUI") == std::string::npos || amount.empty() || amount[0] == '-' ||
                mine != incoming)
                continue;
            found.push_back(otherMovement(network,
                                          incoming,
                                          item["digest"].asString(),
                                          index,
                                          network.native,
                                          incoming ? sender : owner,
                                          numberText(change["amount"]),
                                          isoTime(effects["timestamp"].asString())));
        }
    }
    co_return found;
}
}
