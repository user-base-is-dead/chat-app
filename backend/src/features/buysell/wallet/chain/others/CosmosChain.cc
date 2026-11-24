#include "features/buysell/wallet/chain/others/CosmosChain.h"

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"

namespace features::buysell::wallet
{
namespace
{
constexpr int64_t kGoneAfterMs = 6 * 60 * 1000;

drogon::Task<HttpReply> ask(ChainHttp &http, Network network, std::string path)
{
    for (size_t i = 0; i < network.hosts.size(); ++i)
    {
        try
        {
            const auto reply = co_await http.get(network.hosts[i], path);
            if (reply.status == 200 || reply.status == 404 || i + 1 == network.hosts.size())
                co_return reply;
        }
        catch (const ChainUnavailable &)
        {
            if (i + 1 == network.hosts.size())
                throw;
        }
    }
    throw ChainUnavailable();
}

const Json::Value &baseAccount(const Json::Value &account)
{
    if (account.isMember("base_account"))
        return baseAccount(account["base_account"]);
    if (account.isMember("base_vesting_account"))
        return baseAccount(account["base_vesting_account"]);
    return account;
}

}

drogon::Task<Json::Value> CosmosChain::balances(Network network, std::string address)
{
    const auto reply = co_await ask(http_, network, "/cosmos/bank/v1beta1/balances/" + address + "?pagination.limit=100");
    if (reply.status != 200 || !reply.json["balances"].isArray())
        throw ChainUnavailable();
    Json::Value out;
    out["coins"][network.native] = "0";
    for (const auto &item : reply.json["balances"])
    {
        if (item["denom"].asString() == network.more["denom"].asString())
            out["coins"][network.native] = numberText(item["amount"]);
    }
    co_return out;
}

drogon::Task<Json::Value> CosmosChain::quote(Network network, OtherOrder order)
{
    const auto reply = co_await ask(http_, network, "/cosmos/auth/v1beta1/accounts/" + order.from);
    if (reply.status != 200 || !reply.json["account"].isObject())
        throw core::http::ApiError(drogon::k409Conflict, "transfer_rejected", "Not enough " + network.native + " for this transfer");
    const auto &account = baseAccount(reply.json["account"]);
    Json::Value out;
    out["accountNumber"] = numberText(account["account_number"]);
    out["sequence"] = numberText(account["sequence"]);
    co_return out;
}

drogon::Task<> CosmosChain::send(Network network, std::string raw)
{
    Json::Value body;
    body["tx_bytes"] = raw;
    body["mode"] = "BROADCAST_MODE_SYNC";
    const auto reply = co_await http_.post(network.hosts.front(), "/cosmos/tx/v1beta1/txs", compactJson(body));
    const auto &result = reply.json["tx_response"];
    if (reply.status == 200 && result.isObject() && (numberOf(result["code"]) == 0 || numberOf(result["code"]) == 19))
        co_return;
    if ((reply.status >= 400 && reply.status < 500) || (reply.status == 200 && result.isObject()))
        throw TransferRejected(reply.text.substr(0, 300));
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> CosmosChain::status(Network network, std::string hash, int64_t ageMs)
{
    const auto reply = co_await ask(http_, network, "/cosmos/tx/v1beta1/txs/" + hash);
    const auto &result = reply.json["tx_response"];
    if (reply.status == 200 && result.isObject() && numberOf(result["height"]) > 0)
        co_return OtherStatus{numberOf(result["code"]) == 0 ? "done" : "failed", ""};
    co_return OtherStatus{ageMs > kGoneAfterMs ? "failed" : "pending", ""};
}

drogon::Task<std::vector<Movement>> CosmosChain::recent(Network network, std::string address)
{
    std::vector<Movement> found;
    for (const bool incoming : {true, false})
    {
        const auto query = std::string(incoming ? "transfer.recipient" : "transfer.sender") + "='" + address + "'";
        const auto reply = co_await ask(http_, network, "/cosmos/tx/v1beta1/txs?order_by=ORDER_BY_DESC&limit=20&query=" + queryValue(query));
        if (reply.status != 200)
            co_return found;
        for (const auto &item : reply.json["tx_responses"])
        {
            if (numberOf(item["code"]) != 0)
                continue;
            int64_t index = 0;
            for (const auto &message : item["tx"]["body"]["messages"])
            {
                ++index;
                if (message["@type"].asString() != "/cosmos.bank.v1beta1.MsgSend" ||
                    message[incoming ? "to_address" : "from_address"].asString() != address)
                    continue;
                for (const auto &amount : message["amount"])
                {
                    if (amount["denom"].asString() != network.more["denom"].asString())
                        continue;
                    found.push_back(otherMovement(network,
                                                  incoming,
                                                  item["txhash"].asString(),
                                                  index,
                                                  network.native,
                                                  message[incoming ? "from_address" : "to_address"].asString(),
                                                  numberText(amount["amount"]),
                                                  isoTime(item["timestamp"].asString())));
                }
            }
        }
    }
    co_return found;
}
}
