#include "features/buysell/wallet/chain/others/RippleChain.h"

#include <algorithm>

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/ChainClient.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;

constexpr int64_t kGoneAfterMs = 5 * 60 * 1000;
constexpr int64_t kEpoch = 946684800;
constexpr int64_t kNeedsTag = 0x00020000;

Json::Value accountOf(const std::string &address)
{
    Json::Value parameters;
    parameters["account"] = address;
    parameters["ledger_index"] = "current";
    return parameters;
}

drogon::Task<Json::Value> ask(ChainHttp &http, Network network, std::string method, Json::Value parameters)
{
    Json::Value body;
    body["method"] = method;
    body["params"].append(parameters);
    for (const auto &host : network.hosts)
    {
        try
        {
            const auto reply = co_await http.postJson(host, "/", body);
            if (reply["result"].isObject())
                co_return reply["result"];
        }
        catch (const ChainUnavailable &)
        {
            LOG_WARN << "XRP host failed " << host;
        }
    }
    throw ChainUnavailable();
}
}

drogon::Task<Json::Value> RippleChain::balances(Network network, std::string address)
{
    const auto account = co_await ask(http_, network, "account_info", accountOf(address));
    Json::Value reply;
    if (account["error"].asString() == "actNotFound")
        reply["coins"][network.native] = "0";
    else if (account["account_data"].isObject())
        reply["coins"][network.native] = numberText(account["account_data"]["Balance"]);
    else
        throw ChainUnavailable();
    co_return reply;
}

drogon::Task<Json::Value> RippleChain::quote(Network network, OtherOrder order)
{
    const Json::Value nothing(Json::objectValue);
    const auto account = co_await ask(http_, network, "account_info", accountOf(order.from));
    if (!account["account_data"].isObject())
        throw ApiError(drogon::k409Conflict, "transfer_rejected", "Not enough XRP for this transfer");
    const auto target = co_await ask(http_, network, "account_info", accountOf(order.recipient));
    const auto server = co_await ask(http_, network, "server_state", nothing);
    const auto fee = co_await ask(http_, network, "fee", nothing);
    const auto &ledger = server["state"]["validated_ledger"];
    const auto base = numberOf(ledger["reserve_base"]);
    const auto increment = numberOf(ledger["reserve_inc"]);
    const bool missing = target["error"].asString() == "actNotFound";
    if (base <= 0 || numberOf(ledger["seq"]) <= 0 || (!missing && !target["account_data"].isObject()))
        throw ChainUnavailable();
    Json::Value reply;
    reply["sequence"] = account["account_data"]["Sequence"];
    reply["ledger"] = static_cast<Json::Int64>(numberOf(ledger["seq"]));
    reply["fee"] = std::to_string(std::max<int64_t>(numberOf(fee["drops"]["open_ledger_fee"]), 12));
    reply["reserve"] = std::to_string(base + increment * numberOf(account["account_data"]["OwnerCount"]));
    reply["newAccount"] = missing ? std::to_string(base) : "0";
    reply["needsTag"] = !missing && (numberOf(target["account_data"]["Flags"]) & kNeedsTag) != 0;
    co_return reply;
}

drogon::Task<> RippleChain::send(Network network, std::string raw)
{
    Json::Value parameters;
    parameters["tx_blob"] = raw;
    const auto result = co_await ask(http_, network, "submit", parameters);
    const auto code = result["engine_result"].asString();
    if (code == "tesSUCCESS" || code == "terQUEUED" || code == "tefALREADY")
        co_return;
    if (code.empty() && result["error"].asString().empty())
        throw ChainUnavailable();
    throw TransferRejected(code.empty() ? result["error"].asString() : code);
}

drogon::Task<OtherStatus> RippleChain::status(Network network, std::string hash, int64_t ageMs)
{
    Json::Value parameters;
    parameters["transaction"] = hash;
    const auto result = co_await ask(http_, network, "tx", parameters);
    if (result["validated"].isBool() && result["validated"].asBool())
        co_return OtherStatus{result["meta"]["TransactionResult"].asString() == "tesSUCCESS" ? "done" : "failed", ""};
    co_return OtherStatus{result["error"].asString() == "txnNotFound" && ageMs > kGoneAfterMs ? "failed" : "pending", ""};
}

drogon::Task<std::vector<Movement>> RippleChain::recent(Network network, std::string address)
{
    Json::Value parameters;
    parameters["account"] = address;
    parameters["ledger_index_min"] = -1;
    parameters["ledger_index_max"] = -1;
    parameters["limit"] = 25;
    const auto result = co_await ask(http_, network, "account_tx", parameters);
    std::vector<Movement> found;
    for (const auto &item : result["transactions"])
    {
        const auto &tx = item["tx"];
        const auto &delivered = item["meta"]["delivered_amount"];
        if (!item["validated"].asBool() || tx["TransactionType"].asString() != "Payment" || !delivered.isString() ||
            item["meta"]["TransactionResult"].asString() != "tesSUCCESS" || numberText(delivered) == "0")
            continue;
        const bool incoming = tx["Destination"].asString() == address;
        found.push_back(otherMovement(network,
                                      incoming,
                                      tx["hash"].asString(),
                                      0,
                                      network.native,
                                      tx[incoming ? "Account" : "Destination"].asString(),
                                      numberText(delivered),
                                      (numberOf(tx["date"]) + kEpoch) * 1000));
    }
    co_return found;
}
}
