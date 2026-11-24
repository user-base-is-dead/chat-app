#include "features/buysell/wallet/chain/others/NearChain.h"

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;

constexpr int64_t kGoneAfterMs = 6 * 60 * 1000;

drogon::Task<Json::Value> ask(ChainHttp &http, Network network, std::string method, Json::Value params)
{
    Json::Value body;
    body["jsonrpc"] = "2.0";
    body["id"] = "1";
    body["method"] = method;
    body["params"] = params;
    for (size_t i = 0; i < network.hosts.size(); ++i)
    {
        try
        {
            const auto reply = co_await http.post(network.hosts[i], "/", compactJson(body));
            if (reply.json.isObject() && (reply.json.isMember("result") || reply.json["error"].isObject()))
                co_return reply.json;
        }
        catch (const ChainUnavailable &)
        {
            if (i + 1 == network.hosts.size())
                throw;
        }
    }
    throw ChainUnavailable();
}

Json::Value view(const char *type, const std::string &account)
{
    Json::Value params;
    params["request_type"] = type;
    params["finality"] = "final";
    params["account_id"] = account;
    return params;
}

bool missing(const Json::Value &reply)
{
    return reply["error"]["cause"]["name"].asString() == "UNKNOWN_ACCOUNT";
}
}

drogon::Task<Json::Value> NearChain::balances(Network network, std::string address)
{
    const auto reply = co_await ask(http_, network, "query", view("view_account", address));
    if (!reply["result"].isObject() && !missing(reply))
        throw ChainUnavailable();
    Json::Value out;
    out["coins"][network.native] = reply["result"].isObject() ? numberText(reply["result"]["amount"]) : "0";
    co_return out;
}

drogon::Task<Json::Value> NearChain::quote(Network network, OtherOrder order)
{
    const auto own = co_await ask(http_, network, "query", view("view_account", order.from));
    if (missing(own))
        throw ApiError(drogon::k409Conflict, "transfer_rejected", "Not enough NEAR for this transfer");
    const auto keys = co_await ask(http_, network, "query", view("view_access_key_list", order.from));
    const auto target = co_await ask(http_, network, "query", view("view_account", order.recipient));
    if (missing(target) && order.recipient.size() != 64)
        throw ApiError(drogon::k400BadRequest, "invalid_address", "This NEAR account does not exist");
    Json::Value out;
    out["blockHash"] = own["result"]["block_hash"].asString();
    out["storage"] = numberText(own["result"]["storage_usage"]);
    out["keys"] = Json::Value(Json::arrayValue);
    for (const auto &item : keys["result"]["keys"])
    {
        Json::Value key;
        key["publicKey"] = item["public_key"].asString();
        key["nonce"] = numberText(item["access_key"]["nonce"]);
        out["keys"].append(key);
    }
    co_return out;
}

drogon::Task<> NearChain::send(Network network, std::string raw)
{
    Json::Value params;
    params["signed_tx_base64"] = raw;
    params["wait_until"] = "INCLUDED";
    const auto reply = co_await ask(http_, network, "send_tx", params);
    if (reply.isMember("result"))
        co_return;
    const auto cause = reply["error"]["cause"]["name"].asString();
    if (cause == "INVALID_TRANSACTION" || cause == "PARSE_ERROR")
        throw TransferRejected(compactJson(reply["error"]).substr(0, 300));
    LOG_WARN << "NEAR did not confirm a transfer: " << compactJson(reply["error"]).substr(0, 300);
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> NearChain::status(Network network, std::string hash, int64_t ageMs)
{
    Json::Value params;
    params["tx_hash"] = hash;
    params["sender_account_id"] = "dontcare";
    params["wait_until"] = "FINAL";
    const auto reply = co_await ask(http_, network, "tx", params);
    const auto &status = reply["result"]["status"];
    if (status.isObject())
        co_return OtherStatus{status.isMember("SuccessValue") ? "done" : "failed", ""};
    co_return OtherStatus{reply["error"].isObject() && ageMs > kGoneAfterMs ? "failed" : "pending", ""};
}

drogon::Task<std::vector<Movement>> NearChain::recent(Network, std::string)
{
    co_return std::vector<Movement>{};
}
}
