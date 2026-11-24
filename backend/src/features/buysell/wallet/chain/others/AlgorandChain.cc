#include "features/buysell/wallet/chain/others/AlgorandChain.h"

#include <algorithm>

#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"

namespace features::buysell::wallet
{
namespace
{
constexpr int64_t kGoneAfterMs = 6 * 60 * 1000;

const std::string kIndexer = "https://mainnet-idx.algonode.cloud";

std::string bytesOf(const std::string &hex)
{
    if (hex.size() % 2 != 0 || hex.find_first_not_of("0123456789abcdef") != std::string::npos)
        return "";
    std::string bytes;
    for (size_t i = 0; i < hex.size(); i += 2)
        bytes += static_cast<char>(std::stoi(hex.substr(i, 2), nullptr, 16));
    return bytes;
}
}

drogon::Task<Json::Value> AlgorandChain::balances(Network network, std::string address)
{
    const auto account = co_await http_.getJson(network.hosts.front(), "/v2/accounts/" + address + "?exclude=all");
    Json::Value out;
    out["coins"][network.native] = numberText(account["amount"]);
    co_return out;
}

drogon::Task<Json::Value> AlgorandChain::quote(Network network, OtherOrder order)
{
    const auto host = network.hosts.front();
    const auto own = co_await http_.getJson(host, "/v2/accounts/" + order.from + "?exclude=all");
    const auto target = co_await http_.getJson(host, "/v2/accounts/" + order.recipient + "?exclude=all");
    const auto params = co_await http_.getJson(host, "/v2/transactions/params");
    Json::Value out;
    out["reserve"] = numberText(own["min-balance"]);
    out["newAccount"] = numberText(target["amount"]) == "0";
    out["round"] = static_cast<Json::Int64>(numberOf(params["last-round"]));
    out["genesisId"] = params["genesis-id"].asString();
    out["genesisHash"] = params["genesis-hash"].asString();
    out["fee"] = std::to_string(std::max<int64_t>(numberOf(params["min-fee"]), 1000));
    co_return out;
}

drogon::Task<> AlgorandChain::send(Network network, std::string raw)
{
    const auto reply = co_await http_.post(network.hosts.front(), "/v2/transactions", bytesOf(raw), "application/x-binary");
    if (reply.status == 200 || reply.text.find("already in ledger") != std::string::npos)
        co_return;
    if (reply.status >= 400 && reply.status < 500)
        throw TransferRejected(reply.text.substr(0, 300));
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> AlgorandChain::status(Network, std::string hash, int64_t ageMs)
{
    const auto reply = co_await http_.get(kIndexer, "/v2/transactions/" + hash);
    if (reply.status == 200 && reply.json["transaction"].isObject())
        co_return OtherStatus{"done", ""};
    co_return OtherStatus{reply.status == 404 && ageMs > kGoneAfterMs ? "failed" : "pending", ""};
}

drogon::Task<std::vector<Movement>> AlgorandChain::recent(Network network, std::string address)
{
    std::vector<Movement> found;
    const auto reply = co_await http_.get(kIndexer, "/v2/accounts/" + address + "/transactions?limit=25&tx-type=pay");
    for (const auto &item : reply.json["transactions"])
    {
        const auto &pay = item["payment-transaction"];
        const bool incoming = pay["receiver"].asString() == address;
        if (numberText(pay["amount"]) == "0")
            continue;
        found.push_back(otherMovement(network,
                                      incoming,
                                      item["id"].asString(),
                                      0,
                                      network.native,
                                      incoming ? item["sender"].asString() : pay["receiver"].asString(),
                                      numberText(pay["amount"]),
                                      numberOf(item["round-time"]) * 1000));
    }
    co_return found;
}
}
