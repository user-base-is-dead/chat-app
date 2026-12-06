#include "features/buysell/wallet/prices/PriceService.h"

#include <map>
#include <mutex>
#include <string>
#include <utility>
#include <vector>

#include <drogon/HttpClient.h>
#include <drogon/drogon.h>

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/ListedTokens.h"
#include "features/buysell/wallet/chain/Network.h"
#include "features/buysell/wallet/chain/others/ChainHttp.h"

namespace features::buysell::wallet
{
namespace
{
constexpr auto kHost = "https://api.kraken.com";
constexpr double kTimeout = 6.0;
constexpr int64_t kTickEveryMs = 2500;
constexpr int64_t kStaleMs = 60 * 1000;
constexpr int64_t kMinuteMs = 60 * 1000;
constexpr int64_t kDayMs = 24 * 60 * kMinuteMs;

struct Range
{
    int minutes;
    int64_t spanMs;
    int64_t refreshMs;
};

struct Point
{
    int64_t at;
    double price;
};

struct Series
{
    std::vector<Point> points;
    int64_t askedAt = 0;
};

struct Pair
{
    std::string name;
    std::string answer;
};

std::map<std::string, Pair> makePairs()
{
    std::map<std::string, Pair> pairs = {{"USDT", {"USDTUSD", "USDTZUSD"}},
                                         {"ETH", {"ETHUSD", "XETHZUSD"}},
                                         {"WETH", {"ETHUSD", "XETHZUSD"}},
                                         {"BTCB", {"XBTUSD", "XXBTZUSD"}},
                                         {"BTC", {"XBTUSD", "XXBTZUSD"}},
                                         {"XRP", {"XRPUSD", "XXRPZUSD"}},
                                         {"LTC", {"LTCUSD", "XLTCZUSD"}},
                                         {"ETC", {"ETCUSD", "XETCZUSD"}},
                                         {"DOGE", {"XDGUSD", "XDGUSD"}}};
    for (const std::string symbol : {"USDC", "BNB",  "POL",  "AVAX", "WBTC", "DAI",  "LINK", "UNI",   "AAVE", "SHIB", "PEPE", "ARB",
                                     "OP",   "LDO",  "CRV",  "GRT",  "SAND", "MANA", "APE",  "COMP",  "SNX",  "1INCH", "ENS", "BAT",
                                     "ZRX",  "IMX",  "FET",  "ADA",  "DOT",  "SOL",  "CAKE", "ATOM",  "FIL",  "BCH",  "TRX",  "TON"})
        pairs[symbol] = {symbol + "USD", symbol + "USD"};
    return pairs;
}

const std::map<std::string, Pair> kPairs = makePairs();

const std::map<std::string, Range> kRanges = {{"1h", {1, 60 * kMinuteMs, 30 * 1000}},
                                              {"1d", {5, kDayMs, kMinuteMs}},
                                              {"1w", {60, 7 * kDayMs, 5 * kMinuteMs}},
                                              {"1m", {240, 30 * kDayMs, 10 * kMinuteMs}},
                                              {"all", {10080, 0, 60 * kMinuteMs}}};

constexpr auto kTokenHost = "https://coins.llama.fi";
constexpr int64_t kTokenEveryMs = 60 * 1000;
constexpr int64_t kTokenStaleMs = 15 * 60 * 1000;

const std::map<int, std::string> kPriceChains = {{56, "bsc"}, {1, "ethereum"}, {137, "polygon"}, {42161, "arbitrum"}, {8453, "base"}, {10, "optimism"}, {43114, "avax"}, {1000001950, "tron"}, {1000005010, "solana"}, {1000006070, "ton"}, {59144, "linea"}, {5000, "mantle"}, {324, "era"}, {534352, "scroll"}, {100, "xdai"}, {250, "fantom"}, {42220, "celo"}, {25, "cronos"}, {2222, "kava"}, {321, "kcc"}, {1088, "metis"}, {1313161554, "aurora"}, {204, "op_bnb"}, {169, "manta"}, {146, "sonic"}, {9745, "plasma"}, {999, "hyperliquid"}, {1030, "conflux"}, {61, "ethereumclassic"}, {888, "wan"}, {130, "unichain"}, {80094, "berachain"}, {480, "wc"}, {34443, "mode"}};

const std::map<std::string, std::pair<int, std::string>> kTokenRanges = {
    {"1h", {12, "5m"}}, {"1d", {72, "20m"}}, {"1w", {84, "2h"}}, {"1m", {90, "8h"}}, {"all", {180, "7d"}}};

std::mutex mutex;
std::map<std::string, Series> allSeries;
std::map<std::string, Point> ticks;
int64_t ticksAskedAt = 0;

drogon::Task<Json::Value> ask(std::string path, std::string pair, std::vector<std::pair<std::string, std::string>> parameters)
{
    auto request = drogon::HttpRequest::newHttpRequest();
    request->setMethod(drogon::Get);
    request->setPath(path);
    request->setParameter("pair", pair);
    for (const auto &[name, value] : parameters)
        request->setParameter(name, value);
    const auto response = co_await drogon::HttpClient::newHttpClient(kHost)->sendRequestCoro(request, kTimeout);
    const auto json = response->getJsonObject();
    if (response->getStatusCode() != drogon::k200OK || !json || !(*json)["error"].empty())
        throw std::runtime_error("price service answered with an error");
    co_return (*json)["result"];
}

double number(const Json::Value &value)
{
    return value.isString() ? std::stod(value.asString()) : 0.0;
}

drogon::Task<> refreshSeries(std::string key, Pair pair, Range range)
{
    std::vector<std::pair<std::string, std::string>> parameters = {{"interval", std::to_string(range.minutes)}};
    const auto from = range.spanMs > 0 ? nowMs() - range.spanMs : 0;
    if (from > 0)
        parameters.emplace_back("since", std::to_string(from / 1000 - range.minutes * 120));
    const auto result = co_await ask("/0/public/OHLC", pair.name, parameters);
    const auto &rows = result[pair.answer];
    std::vector<Point> next;
    for (Json::ArrayIndex i = 0; i + 1 < rows.size(); ++i)
    {
        const auto price = number(rows[i][4]);
        const auto at = rows[i][0].asInt64() * 1000 + range.minutes * kMinuteMs;
        if (price > 0 && at >= from)
            next.push_back(Point{at, price});
    }
    if (next.empty())
        co_return;
    std::lock_guard lock(mutex);
    allSeries[key].points = std::move(next);
}

drogon::Task<> refreshTicks()
{
    std::string names;
    for (const auto &[asset, pair] : kPairs)
    {
        if (names.find(pair.name) == std::string::npos)
            names += (names.empty() ? "" : ",") + pair.name;
    }
    const auto result = co_await ask("/0/public/Ticker", names, {});
    std::lock_guard lock(mutex);
    for (const auto &[asset, pair] : kPairs)
    {
        const auto price = number(result[pair.answer]["c"][0]);
        if (price > 0)
            ticks[asset] = Point{nowMs(), price};
    }
}

std::string priceKey(const std::string &asset)
{
    const auto *token = listedById(asset);
    if (token)
    {
        const auto chain = kPriceChains.find(token->coin.chainId);
        return chain == kPriceChains.end() ? "" : chain->second + ":" + token->coin.contract;
    }
    for (const auto &network : networks())
    {
        if (network.native == asset && !network.priceId.empty())
            return "coingecko:" + network.priceId;
    }
    return "";
}

drogon::Task<> refreshTokenTicks(std::map<std::string, std::string> wanted)
{
    std::string list;
    for (const auto &[asset, key] : wanted)
    {
        if (list.find(key) == std::string::npos)
            list += (list.empty() ? "" : ",") + key;
    }
    ChainHttp http;
    const auto reply = co_await http.getJson(kTokenHost, "/prices/current/" + list);
    std::lock_guard lock(mutex);
    for (const auto &[asset, key] : wanted)
    {
        const auto &item = reply["coins"][key];
        const auto price = item["price"].isNumeric() ? item["price"].asDouble() : 0.0;
        const auto sure = item["confidence"].isNumeric() ? item["confidence"].asDouble() : 0.0;
        if (price > 0 && sure >= 0.8)
            ticks[asset] = Point{nowMs(), price};
        else
            ticks[asset] = Point{nowMs(), 0};
    }
}

drogon::Task<> refreshTokenSeries(std::string key, std::string coin, std::string rangeName)
{
    const auto &[span, period] = kTokenRanges.at(rangeName);
    ChainHttp http;
    const auto reply = co_await http.getJson(
        kTokenHost, "/chart/" + coin + "?span=" + std::to_string(span) + "&period=" + period + "&searchWidth=" + period);
    std::vector<Point> next;
    for (const auto &item : reply["coins"][coin]["prices"])
    {
        const auto price = item["price"].isNumeric() ? item["price"].asDouble() : 0.0;
        if (price > 0)
            next.push_back(Point{numberOf(item["timestamp"]) * 1000, price});
    }
    if (next.empty())
        co_return;
    std::lock_guard lock(mutex);
    allSeries[key].points = std::move(next);
}

int64_t extraAskedAt = 0;
int64_t dayAskedAt = 0;
constexpr int64_t kDayEveryMs = 5 * 60 * 1000;
constexpr int64_t kDayMinSpanMs = 20 * 60 * kMinuteMs;

double dayPriceOf(const std::string &asset, int64_t now)
{
    const auto found = allSeries.find(asset + " 1d");
    if (found == allSeries.end() || found->second.points.empty())
        return 0;
    const auto &first = found->second.points.front();
    return now - first.at >= kDayMinSpanMs ? first.price : 0;
}

drogon::Task<> refreshExtraTicks()
{
    std::map<std::string, std::string> wanted;
    for (const auto &network : networks())
    {
        if (!network.priceId.empty() && !kPairs.contains(network.native))
            wanted[network.native] = "coingecko:" + network.priceId;
    }
    if (!wanted.empty())
        co_await refreshTokenTicks(wanted);
}

int64_t staleAfter(const std::string &asset)
{
    return kPairs.contains(asset) ? kStaleMs : kTokenStaleMs;
}

bool takeTurn(int64_t &askedAt, int64_t every)
{
    std::lock_guard lock(mutex);
    const auto now = nowMs();
    if (now - askedAt < every)
        return false;
    askedAt = now;
    return true;
}

int64_t &seriesAskedAt(const std::string &key)
{
    std::lock_guard lock(mutex);
    return allSeries[key].askedAt;
}
}

drogon::Task<Json::Value> PriceService::live()
{
    try
    {
        if (takeTurn(ticksAskedAt, kTickEveryMs))
            co_await refreshTicks();
        if (takeTurn(extraAskedAt, kTokenEveryMs))
            drogon::async_run([]() -> drogon::Task<> {
                try
                {
                    co_await refreshExtraTicks();
                }
                catch (const std::exception &error)
                {
                    LOG_WARN << "Extra prices not updated: " << error.what();
                }
            });
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Prices not updated: " << error.what();
    }
    if (takeTurn(dayAskedAt, kDayEveryMs))
    {
        std::vector<std::string> assets;
        {
            std::lock_guard lock(mutex);
            for (const auto &[asset, tick] : ticks)
            {
                if (tick.price > 0 && asset.find('~') == std::string::npos)
                    assets.push_back(asset);
            }
        }
        drogon::async_run([assets]() -> drogon::Task<> {
            PriceService service;
            for (const auto &asset : assets)
            {
                try
                {
                    co_await service.history(asset, "1d");
                }
                catch (const std::exception &)
                {
                }
                co_await drogon::sleepCoro(drogon::app().getLoop(), 0.3);
            }
        });
    }
    std::lock_guard lock(mutex);
    const auto now = nowMs();
    Json::Value reply(Json::objectValue);
    for (const auto &[asset, tick] : ticks)
    {
        if (tick.price <= 0 || now - tick.at > staleAfter(asset) || asset.find('~') != std::string::npos)
            continue;
        reply[asset]["price"] = tick.price;
        reply[asset]["at"] = static_cast<Json::Int64>(tick.at);
        const auto day = dayPriceOf(asset, now);
        if (day > 0)
            reply[asset]["dayPrice"] = day;
    }
    co_return reply;
}

drogon::Task<Json::Value> PriceService::tokens(std::vector<std::string> ids)
{
    std::map<std::string, std::string> wanted;
    {
        std::lock_guard lock(mutex);
        for (const auto &id : ids)
        {
            const auto key = listedById(id) ? priceKey(id) : std::string();
            if (!key.empty() && nowMs() - ticks[id].at > kTokenEveryMs)
                wanted[id] = key;
        }
    }
    try
    {
        if (!wanted.empty())
            co_await refreshTokenTicks(wanted);
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Token prices not updated: " << error.what();
    }
    std::lock_guard lock(mutex);
    Json::Value reply(Json::objectValue);
    for (const auto &id : ids)
    {
        const auto it = ticks.find(id);
        if (it == ticks.end() || it->second.price <= 0 || nowMs() - it->second.at > kTokenStaleMs)
            continue;
        reply[id]["price"] = it->second.price;
        reply[id]["at"] = static_cast<Json::Int64>(it->second.at);
    }
    co_return reply;
}

drogon::Task<Json::Value> PriceService::history(std::string asset, std::string rangeName)
{
    const auto pair = kPairs.find(asset);
    const auto range = kRanges.find(rangeName);
    if (rangeName == "live")
        co_return co_await live();
    const auto coin = pair == kPairs.end() ? priceKey(asset) : std::string();
    if ((pair == kPairs.end() && coin.empty()) || range == kRanges.end())
        throw core::http::ApiError(drogon::k404NotFound, "price_not_found", "This price is not available");

    const auto key = asset + " " + rangeName;
    try
    {
        if (takeTurn(seriesAskedAt(key), range->second.refreshMs))
        {
            if (pair == kPairs.end())
                co_await refreshTokenSeries(key, coin, rangeName);
            else
                co_await refreshSeries(key, pair->second, range->second);
        }
        if (takeTurn(ticksAskedAt, kTickEveryMs))
            co_await refreshTicks();
    }
    catch (const std::exception &error)
    {
        LOG_WARN << asset << " price not updated: " << error.what();
    }

    std::lock_guard lock(mutex);
    const auto tick = ticks[asset];
    const bool live = tick.price > 0 && nowMs() - tick.at < staleAfter(asset);
    Json::Value reply;
    reply["price"] = live ? Json::Value(tick.price) : Json::Value();
    reply["at"] = static_cast<Json::Int64>(tick.at);
    reply["points"] = Json::Value(Json::arrayValue);
    for (const auto &point : allSeries[key].points)
    {
        Json::Value item;
        item["at"] = static_cast<Json::Int64>(point.at);
        item["price"] = point.price;
        reply["points"].append(item);
    }
    co_return reply;
}
}
