#include "features/buysell/wallet/chain/others/AptosChain.h"

#include <algorithm>

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;

constexpr int64_t kGoneAfterMs = 6 * 60 * 1000;

const std::string kCoin = "0x1::aptos_coin::AptosCoin";
}

drogon::Task<Json::Value> AptosChain::balances(Network network, std::string address)
{
    Json::Value body;
    body["function"] = "0x1::coin::balance";
    body["type_arguments"].append(kCoin);
    body["arguments"].append(address);
    const auto reply = co_await http_.postJson(network.hosts.front(), "/view", body);
    Json::Value out;
    out["coins"][network.native] = reply.isArray() && !reply.empty() ? numberText(reply[0]) : "0";
    co_return out;
}

drogon::Task<Json::Value> AptosChain::quote(Network network, OtherOrder order)
{
    const auto host = network.hosts.front();
    const auto own = co_await http_.get(host, "/accounts/" + order.from);
    const auto target = co_await http_.get(host, "/accounts/" + order.recipient);
    const auto info = co_await http_.getJson(host, "/");
    const auto gas = co_await http_.getJson(host, "/estimate_gas_price");
    if (own.status != 200 && own.status != 404)
        throw ChainUnavailable();
    Json::Value out;
    out["sequence"] = own.status == 200 ? numberText(own.json["sequence_number"]) : "0";
    out["network"] = static_cast<Json::Int64>(numberOf(info["chain_id"]));
    out["gasPrice"] = static_cast<Json::Int64>(std::max<int64_t>(numberOf(gas["gas_estimate"]), 100));
    out["newAccount"] = target.status == 404;
    co_return out;
}

drogon::Task<> AptosChain::send(Network network, std::string raw)
{
    const auto reply = co_await http_.post(network.hosts.front(), "/transactions", raw);
    if (reply.status == 202 || reply.status == 200)
        co_return;
    if (reply.status >= 400 && reply.status < 500)
        throw TransferRejected(reply.text.substr(0, 300));
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> AptosChain::status(Network network, std::string hash, int64_t ageMs)
{
    const auto reply = co_await http_.get(network.hosts.front(), "/transactions/by_hash/" + hash);
    if (reply.status == 200 && reply.json["success"].isBool())
        co_return OtherStatus{reply.json["success"].asBool() ? "done" : "failed", ""};
    co_return OtherStatus{reply.status == 404 && ageMs > kGoneAfterMs ? "failed" : "pending", ""};
}

drogon::Task<std::vector<Movement>> AptosChain::recent(Network network, std::string address)
{
    std::vector<Movement> found;
    const auto reply = co_await http_.get(network.hosts.front(), "/accounts/" + address + "/transactions?limit=25");
    if (reply.status != 200 || !reply.json.isArray())
        co_return found;
    for (const auto &item : reply.json)
    {
        const auto name = item["payload"]["function"].asString();
        if (!item["success"].asBool() || name != "0x1::aptos_account::transfer" || item["payload"]["arguments"].size() < 2)
            continue;
        found.push_back(otherMovement(network,
                                      false,
                                      item["hash"].asString(),
                                      0,
                                      network.native,
                                      item["payload"]["arguments"][0].asString(),
                                      numberText(item["payload"]["arguments"][1]),
                                      numberOf(item["timestamp"]) / 1000));
    }
    co_return found;
}
}
