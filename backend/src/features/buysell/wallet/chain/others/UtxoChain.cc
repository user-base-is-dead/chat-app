#include "features/buysell/wallet/chain/others/UtxoChain.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <limits>
#include <map>
#include <mutex>

#include <trantor/utils/Logger.h>

#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"

namespace features::buysell::wallet
{
namespace
{
constexpr int64_t kGoneAfterMs = 48LL * 60 * 60 * 1000;
constexpr Json::ArrayIndex kMaxCoins = 200;
constexpr auto kRestFor = std::chrono::minutes(2);

std::mutex restMutex;
std::map<std::string, std::chrono::steady_clock::time_point> restUntil;

void rest(const std::string &host)
{
    std::lock_guard lock(restMutex);
    const auto now = std::chrono::steady_clock::now();
    auto &until = restUntil[host];
    if (until <= now)
        LOG_WARN << "UTXO host unavailable, resting for two minutes: " << host;
    until = now + kRestFor;
}

void wake(const std::string &host)
{
    std::lock_guard lock(restMutex);
    restUntil.erase(host);
}

std::vector<std::string> readyFirst(const std::vector<std::string> &hosts)
{
    auto ordered = hosts;
    std::lock_guard lock(restMutex);
    const auto now = std::chrono::steady_clock::now();
    std::stable_partition(ordered.begin(), ordered.end(), [&](const std::string &host)
    {
        const auto found = restUntil.find(host);
        return found == restUntil.end() || found->second <= now;
    });
    return ordered;
}

bool isBook(const std::string &host)
{
    return host.ends_with("/api/v2");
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
    bool retrying = false;
    for (const auto &host : readyFirst(network.hosts))
    {
        const bool book = isBook(host);
        const auto path = "/address/" + address + (book ? "?details=basic" : "");
        try
        {
            const auto account = co_await http_.getJson(host, path);
            int64_t total = 0;
            if (!account.isObject())
                throw ChainUnavailable();
            if (book)
            {
                if (!account.isMember("balance"))
                    throw ChainUnavailable();
                total = numberOf(account["balance"]) + numberOf(account["unconfirmedBalance"]);
            }
            else
            {
                if (!account["chain_stats"].isObject() || !account["mempool_stats"].isObject() ||
                    !account["chain_stats"].isMember("funded_txo_sum") || !account["chain_stats"].isMember("spent_txo_sum") ||
                    !account["mempool_stats"].isMember("funded_txo_sum") || !account["mempool_stats"].isMember("spent_txo_sum"))
                    throw ChainUnavailable();
                for (const char *part : {"chain_stats", "mempool_stats"})
                    total += numberOf(account[part]["funded_txo_sum"]) - numberOf(account[part]["spent_txo_sum"]);
            }
            wake(host);
            if (retrying)
                LOG_INFO << "UTXO balance host fallback succeeded: " << host;
            Json::Value reply;
            reply["coins"][network.native] = std::to_string(std::max<int64_t>(total, 0));
            co_return reply;
        }
        catch (const ChainUnavailable &)
        {
            rest(host);
            retrying = true;
        }
    }
    throw ChainUnavailable();
}

drogon::Task<Json::Value> UtxoChain::quote(Network network, OtherOrder order)
{
    for (const auto &host : readyFirst(network.hosts))
    {
        const bool book = isBook(host);
        const auto listPath = book ? "/utxo/" + order.from : "/address/" + order.from + "/utxo";
        const auto feePath = book ? "/estimatefee/6" : "/v1/fees/recommended";
        try
        {
            const auto list = co_await http_.getJson(host, listPath);
            if (!list.isArray())
                throw ChainUnavailable();
            Json::Value reply;
            reply["utxos"] = Json::Value(Json::arrayValue);
            for (Json::ArrayIndex i = 0; i < std::min(list.size(), kMaxCoins); ++i)
            {
                const auto &utxo = list[i];
                if (!utxo.isObject() || !utxo["txid"].isString() || utxo["txid"].asString().empty() ||
                    !utxo["vout"].isUInt() || !(utxo["value"].isUInt64() ||
                        (utxo["value"].isString() && isAmount(utxo["value"].asString()))))
                    throw ChainUnavailable();
                Json::Value item;
                item["hash"] = utxo["txid"];
                item["index"] = utxo["vout"];
                item["amount"] = numberText(utxo["value"]);
                reply["utxos"].append(item);
            }
            const auto fees = co_await http_.getJson(host, feePath);
            if (!fees.isObject())
                throw ChainUnavailable();
            const auto &fee = fees[book ? "result" : "halfHourFee"];
            double rate = 0;
            if (book && fee.isString())
            {
                const auto text = fee.asString();
                char *end{};
                rate = std::strtod(text.c_str(), &end);
                if (end == text.c_str() || *end != '\0')
                    throw ChainUnavailable();
            }
            else if (fee.isNumeric())
                rate = fee.asDouble();
            else
                throw ChainUnavailable();
            if (book)
                rate *= 1e8 / 1000;
            if (!std::isfinite(rate) || rate < 0 || rate > std::numeric_limits<int>::max())
                throw ChainUnavailable();
            reply["feeRate"] = static_cast<int>(std::ceil(std::max(rate, book && network.native == "DOGE" ? 1000.0 : 1.0)));
            wake(host);
            co_return reply;
        }
        catch (const ChainUnavailable &)
        {
            rest(host);
        }
    }
    throw ChainUnavailable();
}

drogon::Task<> UtxoChain::send(Network network, std::string raw)
{
    for (const auto &host : readyFirst(network.hosts))
    {
        const auto path = isBook(host) ? "/sendtx/" : "/tx";
        HttpReply reply;
        try
        {
            reply = co_await http_.post(host, path, raw, "text/plain", true);
        }
        catch (const ChainUnavailable &)
        {
            rest(host);
            continue;
        }
        if (reply.status == 200 || reply.text.find("already in") != std::string::npos)
        {
            wake(host);
            co_return;
        }
        if (reply.status >= 400 && reply.status < 500)
            throw TransferRejected(reply.text.substr(0, 200));
        if (reply.status < 500 || reply.status >= 600)
            throw ChainUnavailable();
        rest(host);
    }
    throw ChainUnavailable();
}

drogon::Task<OtherStatus> UtxoChain::status(Network network, std::string hash, int64_t ageMs)
{
    bool missing = false;
    for (const auto &host : readyFirst(network.hosts))
    {
        const bool book = isBook(host);
        try
        {
            const auto reply = co_await http_.get(host, "/tx/" + hash);
            const bool bookMissing = book && reply.status == 400 && reply.json.isObject() && reply.json["error"].isString() &&
                                     reply.json["error"].asString().ends_with(" not found");
            if (reply.status == 404 || bookMissing)
            {
                missing = true;
                wake(host);
                continue;
            }
            if (reply.status != 200 || !reply.json.isObject() || reply.json.empty())
                throw ChainUnavailable();
            if (book ? !reply.json["confirmations"].isUInt64() :
                       !reply.json["status"].isObject() || !reply.json["status"]["confirmed"].isBool())
                throw ChainUnavailable();
            const bool confirmed = book ? numberOf(reply.json["confirmations"]) > 0 : reply.json["status"]["confirmed"].asBool();
            wake(host);
            co_return OtherStatus{confirmed ? "done" : "pending", ""};
        }
        catch (const ChainUnavailable &)
        {
            rest(host);
        }
    }
    if (missing)
        co_return OtherStatus{ageMs > kGoneAfterMs ? "failed" : "pending", ""};
    throw ChainUnavailable();
}

drogon::Task<std::vector<Movement>> UtxoChain::recent(Network network, std::string address)
{
    const auto plain = plainAddress(address);
    for (const auto &host : readyFirst(network.hosts))
    {
        const bool book = isBook(host);
        const auto path = book ? "/address/" + address + "?details=txs&pageSize=25" : "/address/" + address + "/txs";
        try
        {
            const auto reply = co_await http_.getJson(host, path);
            if (book && !reply.isObject())
                throw ChainUnavailable();
            const auto &list = book ? reply["transactions"] : reply;
            if (!list.isArray() && !(book && list.isNull() && reply["txs"].isUInt64() && reply["txs"].asUInt64() == 0))
                throw ChainUnavailable();
            std::vector<Movement> found;
            for (const auto &item : list)
            {
                if (!item.isObject() || !item["txid"].isString() || item["txid"].asString().empty() ||
                    !item["vin"].isArray() || !item["vout"].isArray())
                    throw ChainUnavailable();
                const auto inputs = sides(item["vin"], book, true);
                const auto outputs = sides(item["vout"], book, false);
                const auto spent = totalOf(inputs, plain);
                const auto kept = totalOf(outputs, plain);
                const auto hash = item["txid"].asString();
                const auto at = numberOf(book ? item["blockTime"] : item["status"]["block_time"]) * 1000;
                int64_t sent = 0;
                for (const auto &side : outputs)
                    sent += side.address == plain ? 0 : side.value;
                if (spent == 0 && kept > 0)
                    found.push_back(
                        otherMovement(network, true, hash, 0, network.native, otherSide(inputs, plain), std::to_string(kept), at));
                else if (spent > 0 && sent > 0)
                    found.push_back(
                        otherMovement(network, false, hash, 0, network.native, otherSide(outputs, plain), std::to_string(sent), at));
            }
            wake(host);
            co_return found;
        }
        catch (const ChainUnavailable &)
        {
            rest(host);
        }
        catch (const Json::Exception &)
        {
            rest(host);
        }
    }
    throw ChainUnavailable();
}
}
