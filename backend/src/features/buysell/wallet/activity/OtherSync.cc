#include "features/buysell/wallet/activity/OtherSync.h"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <optional>
#include <set>
#include <mutex>

#include <drogon/drogon.h>

#include "features/buysell/wallet/activity/MovementRepository.h"
#include "features/buysell/wallet/activity/HistoryIndex.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/ListedTokens.h"
#include "features/buysell/wallet/chain/others/TronChain.h"
#include "features/buysell/wallet/chain/others/OtherChain.h"

namespace features::buysell::wallet
{
namespace
{
constexpr int64_t kEveryMs = 25 * 1000;
constexpr int64_t kSlowEveryMs = 60 * 1000;
constexpr size_t kMaxRemembered = 20000;
constexpr int kMaxPages = 50;
constexpr int kPageCount = 100;
constexpr int kFreshPages = 5;
constexpr int64_t kUnmatchedIndex = -1000;
constexpr int64_t kFreshWindowMs = 3LL * 24 * 60 * 60 * 1000;
constexpr int64_t kWindowMs = 364LL * 24 * 60 * 60 * 1000;
const std::string kIndexKey = "index";
const std::string kRestart = "*";

std::mutex mutex;
std::map<std::string, int64_t> startedAt;
std::set<std::string> running;

bool due(const std::string &key, int64_t every)
{
    std::lock_guard lock(mutex);
    if (startedAt.size() > kMaxRemembered)
        startedAt.clear();
    auto &last = startedAt[key];
    if (nowMs() - last < every || running.contains(key))
        return false;
    last = nowMs();
    running.insert(key);
    return true;
}

using HistoryPage = TronHistoryPage;

drogon::Task<HistoryPage> indexedEvmPage(const Network &network, const std::string &address,
                                      const std::string &key, const std::string &cursor)
{
    ChainHttp http;
    char chain[16];
    std::snprintf(chain, sizeof(chain), "0x%x", static_cast<unsigned>(network.chainId));
    const auto path = "/api/v2.2/wallets/" + address + "/history?limit=100&order=DESC&chain=" + chain +
                      (cursor.empty() ? "" : "&cursor=" + queryValue(cursor));
    const auto reply = co_await http.getJson("https://deep-index.moralis.io", path, key);
    if (!reply["result"].isArray())
        throw ChainUnavailable();
    HistoryPage page{{}, reply["cursor"].asString()};
    for (const auto &item : reply["result"])
    {
        const auto hash = lowerText(item["hash"].asString());
        const auto at = isoTime(item["block_timestamp"].asString());
        if (!isHexText(hash, 66, 66) || at <= 0 || numberOf(item["receipt_status"]) != 1)
            continue;

        const auto add = [&](const Json::Value &transfer, const std::string &asset, int64_t index) {
            const auto from = lowerText(transfer["from_address"].asString());
            const auto to = lowerText(transfer["to_address"].asString());
            const auto amount = numberText(transfer["value"]);
            if (amount == "0" || (from != address && to != address))
                return;
            const bool incoming = to == address;
            page.movements.push_back(otherMovement(network, incoming, hash, index, asset, incoming ? from : to, amount, at));
        };
        int64_t nativeIndex = -1;
        for (const auto &transfer : item["native_transfers"])
            add(transfer, network.native, nativeIndex--);
        for (const auto &transfer : item["erc20_transfers"])
        {
            const auto contract = lowerText(transfer["address"].asString());
            const auto *coin = coinByContract(network.chainId, contract);
            const auto *listed = listedToken(network.chainId, contract);
            if (transfer["log_index"].isNull() || (!coin && !listed))
                continue;
            add(transfer, coin ? coin->symbol : listed->coin.symbol, numberOf(transfer["log_index"]));
        }
    }
    co_return page;
}

const std::string kTransferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

drogon::Task<std::optional<int64_t>> transferLogIndex(const Network &network, Json::Value &receipts, std::set<int64_t> &used,
                                       const std::string &hash, const std::string &contract,
                                       const std::string &from, const std::string &to, const std::string &amount)
{
    if (!receipts.isMember(hash))
    {
        Json::Value body;
        body["jsonrpc"] = "2.0";
        body["id"] = 1;
        body["method"] = "eth_getTransactionReceipt";
        body["params"] = oneParam(hash);
        ChainHttp http;
        for (const auto &host : network.hosts)
        {
            Json::Value reply;
            try
            {
                reply = co_await http.postJson(host, host.find('/', 8) == std::string::npos ? "/" : "", body);
            }
            catch (const ChainUnavailable &)
            {
                continue;
            }
            if (reply["result"]["logs"].isArray())
            {
                receipts[hash] = reply["result"]["logs"];
                break;
            }
        }
        if (!receipts.isMember(hash))
        {
            LOG_WARN << "Receipt of " << hash << " on " << network.name << " unavailable";
            throw ChainUnavailable();
        }
    }
    for (const auto &log : receipts[hash])
    {
        const auto &topics = log["topics"];
        const auto index = hexToInt(log["logIndex"]);
        const auto units = hexToUnits(log["data"].asString());
        if (used.contains(index) || !topics.isArray() || topics.size() != 3 || lowerText(topics[0].asString()) != kTransferTopic ||
            lowerText(log["address"].asString()) != contract || !units || unitsToText(*units) != amount)
            continue;
        if (lowerText(topics[1].asString()).substr(26) != from.substr(2) || lowerText(topics[2].asString()).substr(26) != to.substr(2))
            continue;
        used.insert(index);
        co_return index;
    }
    co_return std::nullopt;
}

bool sameAddress(const Network &network, const std::string &a, const std::string &b)
{
    return network.kind == "evm" ? lowerText(a) == lowerText(b) : a == b;
}

std::string indexContract(const std::string &asset)
{
    const auto mark = asset.find("_t");
    return mark == std::string::npos ? std::string() : asset.substr(mark + 2);
}

drogon::Task<> addIndexed(std::vector<Movement> &found, int64_t walletId, const Network &network, const std::string &address,
                          const Json::Value &records)
{
    Json::Value receipts(Json::objectValue);
    std::map<std::string, std::set<int64_t>> usedLogs;
    std::map<std::string, int64_t> nativeCount;
    MovementRepository known;
    for (const auto &record : records)
    {
        const auto at = isoTime(record["created_at"].asString());
        const auto status = lowerText(record["status"].asString());
        auto hash = record["hash"].asString();
        if (network.kind == "evm")
            hash = lowerText(hash);
        if (hash.empty() || at <= 0 || status != "completed")
            continue;
        for (const auto &event : record["events"])
        {
            if (event["type"].asString() != "transfer")
                continue;
            const auto &data = event["data"];
            auto from = data["from"].asString();
            auto to = data["to"].asString();
            if (network.kind == "evm")
            {
                from = lowerText(from);
                to = lowerText(to);
            }
            const auto amount = numberText(data["value"]);
            const bool incoming = sameAddress(network, to, address);
            const bool outgoing = sameAddress(network, from, address);
            if (amount == "0" || incoming == outgoing)
                continue;

            const auto contract = indexContract(data["asset"].asString());
            const auto lookup = network.kind == "evm" ? lowerText(contract) : contract;
            const auto *coin = contract.empty() ? nullptr : coinByContract(network.chainId, lookup);
            const auto *listed = contract.empty() || coin ? nullptr : listedToken(network.chainId, lookup);
            const auto symbol = contract.empty() ? network.native : coin ? coin->symbol : listed ? listed->coin.symbol : std::string();
            const auto direction = incoming ? "in" : "out";
            if (symbol.empty() || co_await known.has(walletId, network.chainId, hash, direction, symbol, amount))
                continue;

            int64_t index = 0;
            if (network.kind == "evm" && !contract.empty())
            {
                const auto logIndex = co_await transferLogIndex(network, receipts, usedLogs[hash], hash, lookup, from, to, amount);
                if (!logIndex)
                    LOG_WARN << "No matching transfer log in " << hash << " on " << network.name;
                index = logIndex ? *logIndex : kUnmatchedIndex - nativeCount[hash + direction]++;
            }
            else
                index = -1 - nativeCount[hash + direction]++;
            found.push_back(otherMovement(network, incoming, hash, index, symbol, incoming ? from : to, amount, at));
        }
    }
}

drogon::Task<HistoryPage> indexPage(int64_t walletId, const Network &network, const std::string &address, const std::string &cursor, bool fresh)
{
    HistoryPage page{{}, ""};
    if (fresh)
    {
        const auto to = nowMs();
        std::string token;
        for (int round = 0; round < kFreshPages; ++round)
        {
            const auto reply = co_await historyIndexPage(network, address, to - kFreshWindowMs, to, token, kPageCount);
            co_await addIndexed(page.movements, walletId, network, address, reply.records);
            if (reply.nextToken.empty() || reply.nextToken == token)
                break;
            token = reply.nextToken;
        }
        co_return page;
    }

    const auto bar = cursor.find('|');
    const auto end = cursor.empty() ? nowMs() : std::stoll(cursor.substr(0, bar));
    const auto token = bar == std::string::npos ? std::string() : cursor.substr(bar + 1);
    const auto first = historyIndexStart(network);
    const auto start = std::max<int64_t>(end - kWindowMs, first);
    const auto reply = co_await historyIndexPage(network, address, start, end, token, kPageCount);
    co_await addIndexed(page.movements, walletId, network, address, reply.records);
    if (!reply.nextToken.empty() && reply.nextToken != token)
        page.next = std::to_string(end) + "|" + reply.nextToken;
    else if (start > first)
        page.next = std::to_string(start) + "|";
    co_return page;
}

template <typename Fetch>
drogon::Task<> syncPages(int64_t walletId, int chainId, std::string stream, Fetch fetch)
{
    MovementRepository movements;
    const auto saved = co_await movements.historyCursor(walletId, chainId, stream);
    const auto latest = co_await fetch("");
    for (const auto &item : latest.movements)
        co_await movements.addTo(walletId, item);

    auto cursor = saved.value_or(latest.next);
    if (!cursor.empty())
    {
        const auto older = co_await fetch(cursor);
        for (const auto &item : older.movements)
            co_await movements.addTo(walletId, item);
        if (older.next == cursor)
            throw ChainUnavailable();
        cursor = older.next;
    }
    if (!saved || cursor != *saved)
        co_await movements.setHistoryCursor(walletId, chainId, stream, cursor);
}

template <typename Fetch>
drogon::Task<> drainPages(int64_t walletId, int chainId, std::string stream, Fetch fetch)
{
    MovementRepository movements;
    const auto saved = co_await movements.historyCursor(walletId, chainId, stream);
    if (saved && saved->empty())
    {
        const auto latest = co_await fetch("", true);
        for (const auto &item : latest.movements)
            co_await movements.addTo(walletId, item);
        co_return;
    }
    auto cursor = saved && *saved != kRestart ? *saved : std::string();
    for (int round = 0; round < kMaxPages; ++round)
    {
        HistoryPage page;
        bool lost = false;
        try
        {
            page = co_await fetch(cursor, false);
        }
        catch (const ChainUnavailable &)
        {
            lost = true;
        }
        if (lost)
            throw ChainUnavailable();
        for (const auto &item : page.movements)
            co_await movements.addTo(walletId, item);
        if (page.next.empty() || page.next == cursor)
        {
            co_await movements.setHistoryCursor(walletId, chainId, stream, "");
            co_return;
        }
        cursor = page.next;
        co_await movements.setHistoryCursor(walletId, chainId, stream, cursor);
    }
}

drogon::Task<> sync(int64_t walletId, Network network, std::string address, std::string slot, std::string apiKey)
{
    try
    {
        if (apiKey == kIndexKey)
        {
            co_await drainPages(walletId, network.chainId, "index", [&](std::string cursor, bool fresh) {
                return indexPage(walletId, network, address, cursor, fresh);
            });
        }
        else if (network.kind == "evm")
        {
            co_await syncPages(walletId, network.chainId, "evm", [&](std::string cursor) {
                return indexedEvmPage(network, address, apiKey, cursor);
            });
        }
        else if (network.kind == "tron")
        {
            auto *chain = static_cast<TronChain *>(otherChain(network.kind));
            for (bool tokens : {true, false})
            {
                try
                {
                    co_await syncPages(walletId, network.chainId, tokens ? "trc20" : "trx", [&](std::string cursor) {
                        return chain->historyPage(network, address, tokens, cursor);
                    });
                }
                catch (const std::exception &error)
                {
                    LOG_WARN << "Tron history page failed: " << error.what();
                }
            }
        }
        else
        {
            MovementRepository movements;
            const auto found = co_await otherChain(network.kind)->recent(network, address);
            for (const auto &movement : found)
                co_await movements.addTo(walletId, movement);
        }
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "History of " << network.name << " failed: " << error.what();
    }
    std::lock_guard lock(mutex);
    running.erase(slot);
}

std::string envText(const char *name)
{
    const auto *value = std::getenv(name);
    return value ? std::string(value) : std::string();
}

std::string historyKey(const Network &network)
{
    if (historyIndexReady() && !historyIndexChain(network).empty())
        return kIndexKey;
    if (network.kind != "evm" || network.testnet)
        return {};
    static const std::set<int> indexedChains{1, 10, 25, 56, 100, 137, 146, 250, 1284, 1285, 1329, 2020, 8453, 42161, 43114, 59144};
    const auto moralis = envText("CIVENTH_HISTORY_MORALIS_KEY");
    return indexedChains.contains(network.chainId) ? moralis : std::string();
}

}

void syncOthers(const Wallet &wallet)
{
    std::vector<std::pair<Network, std::string>> indexed;
    for (const auto &network : networks())
    {
        const bool evm = network.kind == "evm";
        const auto it = wallet.addresses.find(network.chainId);
        const auto key = historyKey(network);
        if (evm ? key.empty() : it == wallet.addresses.end())
            continue;
        const auto address = evm ? lowerText(wallet.address) : it->second;
        if (key == kIndexKey)
        {
            indexed.emplace_back(network, address);
            continue;
        }
        const auto slot = std::to_string(wallet.id) + "/" + std::to_string(network.chainId);
        const auto every = evm || network.kind == "ton" || network.kind == "solana" || network.kind == "tron" ? kSlowEveryMs : kEveryMs;
        if (!due(slot, every))
            continue;
        drogon::async_run([id = wallet.id, network, address, slot, key]() -> drogon::Task<> {
            co_await sync(id, network, address, slot, key);
        });
    }
    const auto slot = std::to_string(wallet.id) + "/index";
    if (indexed.empty() || !due(slot, kSlowEveryMs))
        return;
    drogon::async_run([id = wallet.id, indexed, slot]() -> drogon::Task<> {
        for (const auto &[network, address] : indexed)
            co_await sync(id, network, address, slot + "/" + std::to_string(network.chainId), kIndexKey);
        std::lock_guard lock(mutex);
        running.erase(slot);
    });
}
}
