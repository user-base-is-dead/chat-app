#include "features/buysell/wallet/chain/others/UtxoChain.h"

#include <algorithm>
#include <cmath>
#include <cstdlib>

#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"

namespace features::buysell::wallet
{
namespace
{
constexpr int64_t kGoneAfterMs = 48LL * 60 * 60 * 1000;
constexpr Json::ArrayIndex kMaxCoins = 200;

bool isBook(const Network &network)
{
    return network.hosts.front().find("blockbook") != std::string::npos;
}

struct Side
{
    std::string address;
    int64_t value;
};

std::string plainAddress(const std::string &address)
{
    const auto colon = address.find(':');
    return colon == std::string::npos ? address : address.substr(colon + 1);
}

std::string sideAddress(const Json::Value &item, bool book, bool input)
{
    if (!book)
        return input ? item["prevout"]["scriptpubkey_address"].asString() : item["scriptpubkey_address"].asString();
    return item["addresses"].isArray() && !item["addresses"].empty() ? plainAddress(item["addresses"][0].asString()) : "";
}

std::vector<Side> sides(const Json::Value &list, bool book, bool input)
{
    std::vector<Side> found;
    for (const auto &item : list)
        found.push_back(Side{sideAddress(item, book, input), numberOf(!book && input ? item["prevout"]["value"] : item["value"])});
    return found;
}

int64_t totalOf(const std::vector<Side> &list, const std::string &address)
{
    int64_t total = 0;
    for (const auto &side : list)
        total += side.address == address ? side.value : 0;
    return total;
}

std::string otherSide(const std::vector<Side> &list, const std::string &address)
{
    for (const auto &side : list)
    {
        if (!side.address.empty() && side.address != address)
            return side.address;
    }
    return "";
}
}

drogon::Task<Json::Value> UtxoChain::balances(Network network, std::string address)
{
    const std::string path = "/address/" + address + (isBook(network) ? "?details=basic" : "");
    const auto account = co_await http_.getJson(network.hosts.front(), path);
    int64_t total = 0;
    if (isBook(network))
        total = numberOf(account["balance"]) + numberOf(account["unconfirmedBalance"]);
    else
        for (const char *part : {"chain_stats", "mempool_stats"})
            total += numberOf(account[part]["funded_txo_sum"]) - numberOf(account[part]["spent_txo_sum"]);
    Json::Value reply;
    reply["coins"][network.native] = std::to_string(std::max<int64_t>(total, 0));
    co_return reply;
}

drogon::Task<Json::Value> UtxoChain::quote(Network network, OtherOrder order)
{
    const auto host = network.hosts.front();
    const bool book = isBook(network);
    const std::string listPath = book ? "/utxo/" + order.from : "/address/" + order.from + "/utxo";
    const std::string feePath = book ? "/estimatefee/6" : "/v1/fees/recommended";
    const auto list = co_await http_.getJson(host, listPath);
    const auto fees = co_await http_.getJson(host, feePath);
    if (!list.isArray())
        throw ChainUnavailable();
    Json::Value reply;
    reply["utxos"] = Json::Value(Json::arrayValue);
    for (Json::ArrayIndex i = 0; i < std::min(list.size(), kMaxCoins); ++i)
    {
        Json::Value item;
        item["hash"] = list[i]["txid"].asString();
        item["index"] = list[i]["vout"].asInt();
        item["amount"] = numberText(list[i]["value"]);
        reply["utxos"].append(item);
    }
    const double rate = book ? std::atof(fees["result"].asString().c_str()) * 1e8 / 1000 : fees["halfHourFee"].asDouble();
    reply["feeRate"] = static_cast<int>(std::ceil(std::max(rate, book && network.native == "DOGE" ? 1000.0 : 1.0)));
    co_return reply;
}

drogon::Task<> UtxoChain::send(Network network, std::string raw)
{
    const std::string path = isBook(network) ? "/sendtx/" : "/tx";
    const auto reply = co_await http_.post(network.hosts.front(), path, raw, "text/plain");
    if (reply.status == 200 || reply.text.find("already in") != std::string::npos)
        co_return;
    if (reply.status >= 400 && reply.status < 500)
        throw TransferRejected(reply.text.substr(0, 200));
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> UtxoChain::status(Network network, std::string hash, int64_t ageMs)
{
    const auto reply = co_await http_.get(network.hosts.front(), "/tx/" + hash);
    const bool found = reply.status == 200 && reply.json.isObject();
    const bool confirmed = found && (isBook(network) ? numberOf(reply.json["confirmations"]) > 0 : reply.json["status"]["confirmed"].asBool());
    if (confirmed)
        co_return OtherStatus{"done", ""};
    co_return OtherStatus{reply.status == 404 && ageMs > kGoneAfterMs ? "failed" : "pending", ""};
}

drogon::Task<std::vector<Movement>> UtxoChain::recent(Network network, std::string address)
{
    const bool book = isBook(network);
    const std::string path = book ? "/address/" + address + "?details=txs&pageSize=25" : "/address/" + address + "/txs";
    const auto reply = co_await http_.getJson(network.hosts.front(), path);
    const auto list = book ? reply["transactions"] : reply;
    address = plainAddress(address);
    std::vector<Movement> found;
    for (const auto &item : list)
    {
        const auto inputs = sides(item["vin"], book, true);
        const auto outputs = sides(item["vout"], book, false);
        const auto spent = totalOf(inputs, address);
        const auto kept = totalOf(outputs, address);
        const auto hash = item["txid"].asString();
        const auto at = numberOf(book ? item["blockTime"] : item["status"]["block_time"]) * 1000;
        int64_t sent = 0;
        for (const auto &side : outputs)
            sent += side.address == address ? 0 : side.value;
        if (spent == 0 && kept > 0)
            found.push_back(
                otherMovement(network, true, hash, 0, network.native, otherSide(inputs, address), std::to_string(kept), at));
        else if (spent > 0 && sent > 0)
            found.push_back(
                otherMovement(network, false, hash, 0, network.native, otherSide(outputs, address), std::to_string(sent), at));
    }
    co_return found;
}
}
