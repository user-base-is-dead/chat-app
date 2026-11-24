#include "features/buysell/wallet/chain/others/StellarChain.h"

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

constexpr int64_t kBaseReserve = 5000000;
}

drogon::Task<Json::Value> StellarChain::balances(Network network, std::string address)
{
    const auto reply = co_await http_.get(network.hosts.front(), "/accounts/" + address);
    if (reply.status != 200 && reply.status != 404)
        throw ChainUnavailable();
    Json::Value out;
    out["coins"][network.native] = "0";
    for (const auto &item : reply.json["balances"])
    {
        if (item["asset_type"].asString() == "native")
            out["coins"][network.native] = decimalUnits(item["balance"].asString(), 7);
    }
    co_return out;
}

drogon::Task<Json::Value> StellarChain::quote(Network network, OtherOrder order)
{
    const auto host = network.hosts.front();
    const auto own = co_await http_.get(host, "/accounts/" + order.from);
    if (own.status == 404)
        throw ApiError(drogon::k409Conflict, "transfer_rejected", "Not enough XLM for this transfer");
    const auto target = co_await http_.get(host, "/accounts/" + order.recipient);
    const auto fees = co_await http_.getJson(host, "/fee_stats");
    if (own.status != 200 || (target.status != 200 && target.status != 404))
        throw ChainUnavailable();
    const auto entries = numberOf(own.json["subentry_count"]) + numberOf(own.json["num_sponsoring"]) - numberOf(own.json["num_sponsored"]);
    Json::Value out;
    out["sequence"] = numberText(own.json["sequence"]);
    out["fee"] = std::to_string(std::max<int64_t>(numberOf(fees["fee_charged"]["p90"]), 100));
    out["reserve"] = std::to_string((2 + entries) * kBaseReserve);
    out["newAccount"] = target.status == 404;
    out["minimum"] = std::to_string(2 * kBaseReserve);
    out["needsMemo"] = target.json["data"].isMember("config.memo_required");
    co_return out;
}

drogon::Task<> StellarChain::send(Network network, std::string raw)
{
    const auto reply = co_await http_.post(
        network.hosts.front(), "/transactions_async", "tx=" + queryValue(raw), "application/x-www-form-urlencoded");
    const auto status = reply.json["tx_status"].asString();
    if (status == "PENDING" || status == "DUPLICATE")
        co_return;
    if (status == "ERROR" || reply.status == 400)
        throw TransferRejected(reply.text.substr(0, 300));
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> StellarChain::status(Network network, std::string hash, int64_t ageMs)
{
    const auto reply = co_await http_.get(network.hosts.front(), "/transactions/" + hash);
    if (reply.status == 200 && reply.json["successful"].isBool())
        co_return OtherStatus{reply.json["successful"].asBool() ? "done" : "failed", ""};
    co_return OtherStatus{reply.status == 404 && ageMs > kGoneAfterMs ? "failed" : "pending", ""};
}

drogon::Task<std::vector<Movement>> StellarChain::recent(Network network, std::string address)
{
    std::vector<Movement> found;
    const auto reply = co_await http_.get(network.hosts.front(), "/accounts/" + address + "/payments?order=desc&limit=25");
    if (reply.status != 200)
        co_return found;
    for (const auto &item : reply.json["_embedded"]["records"])
    {
        const auto type = item["type"].asString();
        const bool created = type == "create_account";
        if ((!created && (type != "payment" || item["asset_type"].asString() != "native")) || !item["transaction_successful"].asBool())
            continue;
        const auto from = item[created ? "funder" : "from"].asString();
        const auto to = item[created ? "account" : "to"].asString();
        const bool incoming = to == address;
        found.push_back(otherMovement(network,
                                      incoming,
                                      item["transaction_hash"].asString(),
                                      numberOf(item["id"]),
                                      network.native,
                                      incoming ? from : to,
                                      decimalUnits(item[created ? "starting_balance" : "amount"].asString(), 7),
                                      isoTime(item["created_at"].asString())));
    }
    co_return found;
}
}
