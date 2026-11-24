#include "features/buysell/wallet/chain/ChainService.h"

#include <algorithm>
#include <map>
#include <mutex>

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/ListedTokens.h"
#include "features/buysell/wallet/chain/Network.h"
#include "features/buysell/wallet/chain/others/AddressCode.h"
#include "features/buysell/wallet/chain/others/OtherChain.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;

const std::string kBalanceOf = "70a08231";
const std::string kNativeBalance = "4d2301cc";
const std::string kSymbol = "95d89b41";
const std::string kDecimals = "313ce567";
const std::string kTransfer = "0xa9059cbb";
const std::string kAggregate = "0x82ad56cb";
const std::string kStranger = "0x5f3a9c17e2b84d60a1c7f9d3e6b2804c9a7d51e3";
const std::string kMulticall = "0xcA11bde05977b3631167028862bE2a173976CA11";

constexpr int64_t kFreshMs = 2500;
constexpr int64_t kOtherFreshMs = 12000;
constexpr int64_t kTonFreshMs = 30000;
constexpr int64_t kFindEveryMs = 10 * 60 * 1000;
constexpr size_t kFindBatch = 400;
constexpr Json::ArrayIndex kMaxTokens = 50;
constexpr size_t kCallSize = 192;
constexpr size_t kMaxCached = 20000;

struct Saved
{
    int64_t at;
    Json::Value coins;
};

std::mutex mutex;
std::map<std::string, Saved> saved;
std::map<std::string, int64_t> searchedAt;

ApiError unavailable()
{
    return ApiError(drogon::k502BadGateway, "chain_unavailable", "The blockchain is not reachable right now. Try again.");
}

const Network &requireNetwork(int chainId)
{
    const auto *network = findNetwork(chainId);
    if (!network)
        throw ApiError(drogon::k400BadRequest, "invalid_network", "This network is not supported");
    return *network;
}

bool searchDue(const std::string &key)
{
    std::lock_guard lock(mutex);
    if (searchedAt.size() > kMaxCached)
        searchedAt.clear();
    auto &last = searchedAt[key];
    if (nowMs() - last < kFindEveryMs)
        return false;
    last = nowMs();
    return true;
}

std::string requireAddress(const Wallet &wallet, int chainId)
{
    const auto it = wallet.addresses.find(chainId);
    if (it == wallet.addresses.end())
        throw ApiError(drogon::k409Conflict, "network_off", "Turn on this network first");
    return it->second;
}

std::string numberWord(size_t value)
{
    char text[32];
    std::snprintf(text, sizeof(text), "%llx", static_cast<unsigned long long>(value));
    const std::string digits = text;
    return std::string(64 - digits.size(), '0') + digits;
}

std::string aggregateData(const std::vector<Target> &targets, const std::string &address)
{
    std::string data = kAggregate + numberWord(32) + numberWord(targets.size());
    for (size_t i = 0; i < targets.size(); ++i)
        data += numberWord(targets.size() * 32 + i * kCallSize);
    for (const auto &target : targets)
    {
        data += paddedWord(target.contract) + numberWord(1) + numberWord(96) + numberWord(36);
        data += target.selector + paddedWord(lowerText(address)) + std::string(56, '0');
    }
    return data;
}

std::vector<Target> balanceTargets(const std::vector<Coin> &coins)
{
    std::vector<Target> targets;
    for (const auto &coin : coins)
        targets.push_back(coin.contract.empty() ? Target{lowerText(kMulticall), kNativeBalance} : Target{coin.contract, kBalanceOf});
    return targets;
}

size_t sizeAt(const std::string &data, size_t byte)
{
    const auto start = 2 + byte * 2;
    if (data.size() < start + 64)
        throw unavailable();
    return static_cast<size_t>(hexToInt(Json::Value("0x" + data.substr(start + 48, 16))));
}

std::vector<std::string> readAggregate(const std::string &data, size_t count)
{
    std::vector<std::string> answers(count);
    const auto base = sizeAt(data, 0) + 32;
    if (sizeAt(data, base - 32) != count)
        throw unavailable();
    for (size_t i = 0; i < count; ++i)
    {
        const auto item = base + sizeAt(data, base + i * 32);
        const bool success = sizeAt(data, item) == 1;
        const auto bytes = item + sizeAt(data, item + 32);
        const auto size = sizeAt(data, bytes);
        if (success && size >= 32 && size <= 1024 && data.size() >= 2 + (bytes + 32 + size) * 2)
            answers[i] = data.substr(2 + (bytes + 32) * 2, size * 2);
    }
    return answers;
}

Json::Value readBalances(const std::string &data, const std::vector<Coin> &coins)
{
    Json::Value balances(Json::objectValue);
    const auto answers = readAggregate(data, coins.size());
    for (size_t i = 0; i < coins.size(); ++i)
    {
        if (!answers[i].empty())
            balances[coins[i].symbol] = "0x" + answers[i].substr(0, 64);
    }
    return balances;
}

std::string readText(const std::string &answer)
{
    const bool dynamic = answer.size() >= 192 && answer.substr(0, 64) == numberWord(32);
    const auto size = dynamic ? hexToUnits("0x" + answer.substr(64, 64)) : std::optional<unsigned __int128>(32);
    if (!size || *size > 32)
        return "";
    std::string text;
    const size_t start = dynamic ? 128 : 0;
    for (size_t i = 0; i < static_cast<size_t>(*size) && start + i * 2 + 2 <= answer.size(); ++i)
    {
        const auto letter = static_cast<char>(std::stoi(answer.substr(start + i * 2, 2), nullptr, 16));
        if (letter == '\0')
            break;
        text += letter;
    }
    return plainSymbol(text);
}

std::string quantity(const ChainResult &result)
{
    if (!result.error.empty() || !result.value.isString() || !isHexText(result.value.asString(), 3, 66))
        throw unavailable();
    return result.value.asString();
}

ChainCall makeCall(const std::string &method, const Json::Value &first, const std::string &block)
{
    Json::Value params(Json::arrayValue);
    params.append(first);
    if (!block.empty())
        params.append(block);
    return ChainCall{method, params};
}
}

void describe(Json::Value *reply)
{
    Json::Value listed(Json::arrayValue);
    for (const auto &id : (*reply)["coins"].getMemberNames())
    {
        const auto *token = listedById(id);
        if (token)
            listed.append(toJson(*token));
    }
    (*reply)["listed"] = listed;
    if ((*reply)["tokens"].size() > kMaxTokens)
        (*reply)["tokens"].resize(kMaxTokens);
}

void clearSaved(int chainId, int64_t walletId)
{
    std::lock_guard lock(mutex);
    saved.erase(std::to_string(chainId) + '/' + std::to_string(walletId));
}

drogon::Task<std::vector<std::string>> ChainService::askMany(Network network, std::vector<Target> targets, std::string address)
{
    Json::Value call;
    call["to"] = kMulticall;
    call["data"] = aggregateData(targets, address);
    const auto result = co_await chain_.call(network, makeCall("eth_call", call, "latest"));
    if (!result.error.empty() || !result.value.isString())
        throw ChainUnavailable();
    co_return readAggregate(result.value.asString(), targets.size());
}

drogon::Task<> ChainService::findListed(Network network, Wallet wallet)
{
    try
    {
        co_await searchListed(network, wallet);
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Token search of " << network.name << " failed: " << error.what();
    }
}

drogon::Task<> ChainService::searchListed(Network network, Wallet wallet)
{
    const auto contracts = listedContracts(network.chainId);
    for (size_t start = 0; start < contracts.size(); start += kFindBatch)
    {
        std::vector<Target> targets;
        for (size_t i = start; i < std::min(start + kFindBatch, contracts.size()); ++i)
            targets.push_back(Target{contracts[i], kBalanceOf});
        const auto answers = co_await askMany(network, targets, wallet.address);
        std::vector<Target> found;
        for (size_t i = 0; i < answers.size(); ++i)
        {
            const auto amount = answers[i].empty() ? std::nullopt : hexToUnits("0x" + answers[i].substr(0, 64));
            if (amount && *amount > 0)
                found.push_back(Target{targets[i].contract, kBalanceOf});
        }
        if (found.empty())
            continue;
        const auto strangers = co_await askMany(network, found, kStranger);
        for (size_t i = 0; i < found.size(); ++i)
        {
            const auto amount = strangers[i].empty() ? std::nullopt : hexToUnits("0x" + strangers[i].substr(0, 64));
            if (amount && *amount == 0)
                co_await tokens_.add(wallet.id, network.chainId, found[i].contract);
        }
    }
}

drogon::Task<> ChainService::addToken(int chainId, Wallet wallet, std::string contract)
{
    const auto &network = requireNetwork(chainId);
    const auto *known = listedToken(chainId, contract);
    if (known)
    {
        co_await tokens_.add(wallet.id, chainId, known->coin.contract);
        clearSaved(chainId, wallet.id);
        co_return;
    }
    const auto wanted = lowerText(contract);
    if (network.kind != "evm" || !isAddress(wanted))
        throw ApiError(drogon::k400BadRequest, "invalid_token", "Enter a valid token contract address. It starts with 0x");
    if (coinByContract(chainId, wanted))
        throw ApiError(drogon::k409Conflict, "token_listed", "This token is already in your list");
    std::vector<std::string> answers;
    try
    {
        std::vector<Target> targets = {Target{wanted, kBalanceOf}, Target{wanted, kDecimals}};
        answers = co_await askMany(network, targets, wallet.address);
    }
    catch (const ChainUnavailable &)
    {
        throw unavailable();
    }
    if (answers[0].empty() || answers[1].empty())
        throw ApiError(drogon::k400BadRequest, "invalid_token", "No token was found at this address on " + network.name);
    co_await tokens_.add(wallet.id, chainId, wanted);
    clearSaved(chainId, wallet.id);
}

drogon::Task<> ChainService::removeToken(int chainId, Wallet wallet, std::string contract)
{
    const auto *known = listedToken(chainId, contract);
    co_await tokens_.remove(wallet.id, chainId, known ? known->coin.contract : contract.rfind("0x", 0) == 0 ? lowerText(contract) : contract);
    clearSaved(chainId, wallet.id);
}

drogon::Task<Json::Value> ChainService::evmTokens(Network network, Wallet wallet)
{
    Json::Value tokens(Json::arrayValue);
    const auto contracts = co_await tokens_.list(wallet.id, network.chainId);
    if (contracts.empty())
        co_return tokens;
    std::vector<Target> targets;
    for (const auto &contract : contracts)
    {
        targets.push_back(Target{contract, kBalanceOf});
        targets.push_back(Target{contract, kSymbol});
        targets.push_back(Target{contract, kDecimals});
    }
    const auto answers = co_await askMany(network, targets, wallet.address);
    for (size_t i = 0; i < contracts.size(); ++i)
    {
        const auto amount = answers[i * 3].empty() ? std::nullopt : hexToUnits("0x" + answers[i * 3].substr(0, 64));
        if (!amount)
            continue;
        auto token = otherToken(contracts[i], unitsToText(*amount));
        token["symbol"] = answers[i * 3 + 1].empty() ? "" : readText(answers[i * 3 + 1]);
        const auto decimals = answers[i * 3 + 2].empty() ? std::nullopt : hexToUnits("0x" + answers[i * 3 + 2].substr(0, 64));
        if (decimals && *decimals <= 36)
            token["decimals"] = static_cast<int>(*decimals);
        tokens.append(token);
    }
    co_return tokens;
}

drogon::Task<Json::Value> ChainService::otherBalances(Network network, Wallet wallet, std::string address)
{
    const auto key = std::to_string(network.chainId) + '/' + std::to_string(wallet.id);
    {
        std::lock_guard lock(mutex);
        const auto it = saved.find(key);
        if (it != saved.end() && nowMs() - it->second.at < (network.kind == "ton" ? kTonFreshMs : kOtherFreshMs))
            co_return it->second.coins;
    }
    Json::Value reply;
    try
    {
        reply = co_await otherChain(network.kind)->balances(network, address);
    }
    catch (const ChainUnavailable &)
    {
        throw unavailable();
    }
    reply["chainId"] = network.chainId;
    const auto added = co_await tokens_.list(wallet.id, network.chainId);
    for (const auto &contract : added)
    {
        const auto *token = listedToken(network.chainId, contract);
        if (token && !reply["coins"].isMember(token->coin.symbol))
            reply["coins"][token->coin.symbol] = "0";
    }
    describe(&reply);
    std::lock_guard lock(mutex);
    saved[key] = Saved{nowMs(), reply};
    co_return reply;
}

drogon::Task<Json::Value> ChainService::otherQuote(Network network,
                                                   std::string address,
                                                   std::string asset,
                                                   std::string recipient,
                                                   std::string amount)
{
    const auto *coin = findCoin(network.chainId, asset);
    if (!coin)
        throw ApiError(drogon::k400BadRequest, "invalid_asset", "This coin is not supported on this network");
    if (!isCoinAddress(network.chainId, recipient))
        throw ApiError(drogon::k400BadRequest, "invalid_address", "Enter a valid address");
    if (!isAmount(amount))
        throw ApiError(drogon::k400BadRequest, "invalid_amount", "Enter a valid amount");
    try
    {
        co_return co_await otherChain(network.kind)->quote(network, OtherOrder{address, *coin, recipient, amount});
    }
    catch (const ChainUnavailable &)
    {
        throw unavailable();
    }
}

drogon::Task<Json::Value> ChainService::balances(int chainId, Wallet wallet)
{
    const auto &network = requireNetwork(chainId);
    if (network.kind != "evm")
        co_return co_await otherBalances(network, wallet, requireAddress(wallet, chainId));
    const auto address = wallet.address;
    const auto key = std::to_string(chainId) + '/' + std::to_string(wallet.id);
    Json::Value reply;
    reply["chainId"] = chainId;
    {
        std::lock_guard lock(mutex);
        const auto it = saved.find(key);
        if (it != saved.end() && nowMs() - it->second.at < kFreshMs)
        {
            co_return it->second.coins;
        }
    }

    const auto coins = coinsOf(chainId);
    Json::Value call;
    call["to"] = kMulticall;
    call["data"] = aggregateData(balanceTargets(coins), address);
    ChainResult result;
    try
    {
        result = co_await chain_.call(network, makeCall("eth_call", call, "latest"));
    }
    catch (const ChainUnavailable &)
    {
        throw unavailable();
    }
    if (!result.error.empty() || !result.value.isString())
        throw unavailable();
    reply["coins"] = readBalances(result.value.asString(), coins);
    reply["tokens"] = Json::Value(Json::arrayValue);
    try
    {
        if (searchDue(key))
            drogon::async_run([this, network, wallet]() -> drogon::Task<> { co_await findListed(network, wallet); });
        const auto tokens = co_await evmTokens(network, wallet);
        for (const auto &token : tokens)
        {
            const auto *known = listedToken(chainId, token["contract"].asString());
            if (known)
                reply["coins"][known->coin.symbol] = token["amount"];
            else
                reply["tokens"].append(token);
        }
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Tokens of " << network.name << " failed: " << error.what();
    }

    describe(&reply);
    std::lock_guard lock(mutex);
    if (saved.size() > kMaxCached)
        saved.clear();
    saved[key] = Saved{nowMs(), reply};
    co_return reply;
}

drogon::Task<Json::Value> ChainService::quote(int chainId,
                                              Wallet wallet,
                                              std::string asset,
                                              std::string recipient,
                                              std::string amount)
{
    const auto &network = requireNetwork(chainId);
    if (network.kind != "evm")
        co_return co_await otherQuote(network, requireAddress(wallet, chainId), asset, recipient, amount);
    const auto address = wallet.address;
    const auto *coin = findCoin(chainId, asset);
    if (!coin)
        throw ApiError(drogon::k400BadRequest, "invalid_asset", "This coin is not supported on this network");
    if (!isAddress(recipient))
        throw ApiError(drogon::k400BadRequest, "invalid_address", "Enter a valid address");
    if (!isHexText(amount, 3, 66))
        throw ApiError(drogon::k400BadRequest, "invalid_amount", "Enter a valid amount");

    Json::Value transaction;
    transaction["from"] = address;
    if (coin->contract.empty())
    {
        transaction["to"] = recipient;
        transaction["value"] = amount;
    }
    else
    {
        transaction["to"] = coin->contract;
        transaction["data"] = kTransfer + paddedWord(lowerText(recipient)) + paddedWord(amount);
    }

    std::vector<ChainCall> calls;
    calls.push_back(makeCall("eth_getTransactionCount", address, "pending"));
    calls.push_back(ChainCall{"eth_gasPrice", Json::Value(Json::arrayValue)});
    calls.push_back(makeCall("eth_estimateGas", transaction, ""));

    std::vector<ChainResult> results;
    try
    {
        results = co_await chain_.callAll(network, std::move(calls));
    }
    catch (const ChainUnavailable &)
    {
        throw unavailable();
    }
    if (!results[2].error.empty())
        throw ApiError(drogon::k409Conflict,
                       "transfer_rejected",
                       "Not enough " + network.native + " for the network fee, or not enough " + asset);

    Json::Value reply;
    reply["nonce"] = quantity(results[0]);
    reply["gasPrice"] = quantity(results[1]);
    reply["gas"] = quantity(results[2]);
    co_return reply;
}
}
