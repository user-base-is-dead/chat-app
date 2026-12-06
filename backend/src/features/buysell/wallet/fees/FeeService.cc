#include "features/buysell/wallet/fees/FeeService.h"

#include <algorithm>
#include <deque>
#include <mutex>
#include <unordered_map>

#include "core/http/ApiError.h"
#include "core/id/Snowflake.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;
using core::http::stringField;
using Units = unsigned __int128;

constexpr Units kCent = 10000000000000000ULL;
constexpr Units kServiceFee = kCent;
constexpr Units kMaxNetworkFee = kCent * 500;
constexpr int64_t kFirstGas = 170000;
constexpr int64_t kNextGas = 110000;
constexpr int64_t kSwapGas = 650000;
constexpr int64_t kFirstExtraGas = 60000;
constexpr size_t kMaxSwapData = 48000;
const std::string kSwapRouter = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";
constexpr int64_t kWaitMs = 2 * 60 * 1000;
constexpr size_t kMaxPerMinute = 10;
constexpr int kRecent = 10;

std::mutex limitMutex;
std::unordered_map<int64_t, std::deque<int64_t>> recentSends;

void takeTurn(int64_t userId)
{
    std::lock_guard lock(limitMutex);
    auto &times = recentSends[userId];
    const auto now = nowMs();
    while (!times.empty() && now - times.front() > 60000)
        times.pop_front();
    if (times.size() >= kMaxPerMinute)
        throw ApiError(drogon::k429TooManyRequests, "too_many_transfers", "Too many transfers. Wait a minute and try again.");
    times.push_back(now);
}

std::string lower(std::string text)
{
    std::transform(text.begin(), text.end(), text.begin(), [](unsigned char c) { return std::tolower(c); });
    return text;
}

Units feeField(const Json::Value &body, const char *name)
{
    const auto text = stringField(body, name);
    if (text.empty() || text.size() > 24 || text.find_first_not_of("0123456789") != std::string::npos)
        throw ApiError(drogon::k400BadRequest, "invalid_transfer", "This transfer is not valid");
    Units value = 0;
    for (const char digit : text)
        value = value * 10 + static_cast<Units>(digit - '0');
    return value;
}

Units roundedFee(Units cost)
{
    const Units cushioned = cost * 13 / 10;
    const Units cents = (cushioned + kCent - 1) / kCent;
    return std::max<Units>(cents, 1) * kCent;
}

ApiError unavailable()
{
    return ApiError(drogon::k502BadGateway, "chain_unavailable", "The blockchain is not reachable right now. Try again.");
}

ApiError paused()
{
    return ApiError(drogon::k503ServiceUnavailable, "fees_paused", "USDT transfers are paused right now. Try again later.");
}

Json::Value atLatest(const Json::Value &first)
{
    Json::Value params(Json::arrayValue);
    params.append(first);
    params.append("latest");
    return params;
}
}

drogon::Task<FeeService::ChainState> FeeService::chainState(std::string address, bool swap)
{
    std::vector<ChainCall> calls;
    calls.push_back(ChainCall{"eth_gasPrice", Json::Value(Json::arrayValue)});
    calls.push_back(priceCall(homePriceFeed()));
    calls.push_back(ChainCall{"eth_getCode", atLatest(address)});
    calls.push_back(ChainCall{"eth_getTransactionCount", atLatest(address)});
    calls.push_back(operationNonceCall(address));

    std::vector<ChainResult> results;
    try
    {
        results = co_await chain_.callAll(homeNetwork(), std::move(calls));
    }
    catch (const ChainUnavailable &)
    {
        throw unavailable();
    }
    for (const auto &result : results)
    {
        if (!result.error.empty() || !result.value.isString())
            throw unavailable();
    }

    const auto gasPrice = hexToInt(results[0].value);
    const auto bnbPrice = priceFrom(results[1]);
    if (gasPrice <= 0 || bnbPrice <= 0)
        throw paused();

    ChainState state;
    state.delegated = lower(results[2].value.asString()) == "0xef0100" + lower(kAccountCode.substr(2));
    state.accountNonce = hexToInt(results[3].value);
    state.operationNonce = hexToInt(results[4].value);
    const auto gas = swap ? kSwapGas + (state.delegated ? 0 : kFirstExtraGas) : state.delegated ? kNextGas : kFirstGas;
    state.cost = static_cast<Units>(gas) * static_cast<Units>(gasPrice) * static_cast<Units>(bnbPrice) / 100000000;
    co_return state;
}

drogon::Task<bool> FeeService::isOwnWallet(int64_t userId, std::string recipient)
{
    const auto wallets = co_await wallets_.list(userId);
    const auto target = lower(recipient);
    co_return std::any_of(
        wallets.begin(), wallets.end(), [&](const Wallet &wallet) { return lower(wallet.address) == target; });
}

drogon::Task<Json::Value> FeeService::quote(int64_t userId, Wallet wallet, std::string recipient, bool swap)
{
    if (!swap && !isAddress(recipient))
        throw ApiError(drogon::k400BadRequest, "invalid_address", "Enter a valid address");
    Json::Value reply;
    reply["ready"] = false;
    if (!isGasless(homeNetwork()))
        co_return reply;
    const auto status = co_await relayer_.status();
    reply["ready"] = status.ready;
    if (!status.ready)
        co_return reply;
    const auto state = co_await chainState(wallet.address, swap);
    const bool own = swap || co_await isOwnWallet(userId, recipient);
    reply["networkFee"] = unitsToText(roundedFee(state.cost));
    reply["serviceFee"] = own ? "0" : unitsToText(kServiceFee);
    reply["collector"] = status.collector;
    reply["delegated"] = state.delegated;
    reply["accountNonce"] = static_cast<Json::Int64>(state.accountNonce);
    reply["operationNonce"] = static_cast<Json::Int64>(state.operationNonce);
    co_return reply;
}

drogon::Task<Transfer> FeeService::send(int64_t userId, Wallet wallet, Json::Value body)
{
    if (!isGasless(homeNetwork()))
        throw paused();
    Transfer transfer{core::id::next(),
                      homeNetwork().chainId,
                      stringField(body, "op"),
                      "USDT",
                      stringField(body, "recipient"),
                      stringField(body, "amount"),
                      body["nonce"].isInt64() ? body["nonce"].asInt64() : -1,
                      "pending",
                      nowMs(),
                      stringField(body, "op"),
                      stringField(body, "networkFee"),
                      stringField(body, "serviceFee")};
    if (!isHexText(transfer.opHash, 66, 66) || !isAddress(transfer.recipient) || !isAmount(transfer.amount) ||
        transfer.nonce < 0 || !isHexText(stringField(body, "signature"), 132, 132))
        throw ApiError(drogon::k400BadRequest, "invalid_transfer", "This transfer is not valid");
    const auto networkFee = feeField(body, "networkFee");
    const auto serviceFee = feeField(body, "serviceFee");
    takeTurn(userId);

    const auto state = co_await chainState(wallet.address, false);
    const bool own = co_await isOwnWallet(userId, transfer.recipient);
    if (serviceFee != (own ? Units(0) : kServiceFee) || networkFee < state.cost || networkFee > kMaxNetworkFee)
        throw ApiError(drogon::k409Conflict, "fee_changed", "The fee has changed. Check the transfer again.");

    Json::Value order;
    order["op"] = transfer.opHash;
    order["sender"] = wallet.address;
    order["recipient"] = transfer.recipient;
    order["amount"] = transfer.amount;
    order["fee"] = unitsToText(networkFee + serviceFee);
    order["nonce"] = std::to_string(transfer.nonce);
    order["signature"] = stringField(body, "signature");
    if (body["authorization"].isObject())
        order["authorization"] = body["authorization"];

    co_return co_await relay(wallet, transfer, order, state.operationNonce, false);
}

drogon::Task<Transfer> FeeService::relay(Wallet wallet, Transfer transfer, Json::Value order, int64_t operationNonce, bool swap)
{
    if (transfer.nonce != operationNonce)
        throw ApiError(drogon::k409Conflict, "transfer_stale", "Another transfer is still running. Check the transfer again.");

    const auto recent = co_await transfers_.list(wallet.id, HistoryFilter{}, kRecent);
    for (const auto &item : recent)
    {
        if (item.status == "pending" && !item.opHash.empty() && item.opHash != transfer.opHash &&
            item.nonce >= operationNonce && nowMs() - item.createdAt < kWaitMs)
            throw ApiError(drogon::k409Conflict, "transfer_running", "The last transfer is still running. Wait a moment.");
    }

    const bool added = co_await transfers_.add(wallet.id, transfer);
    if (!added)
    {
        const auto existing = co_await transfers_.find(wallet.id, transfer.hash);
        if (!existing)
            throw ApiError(drogon::k409Conflict, "transfer_exists", "This transfer was already sent");
        transfer.id = existing->id;
        co_await transfers_.reuse(transfer.id, transfer);
    }

    const auto reply = swap ? co_await relayer_.swap(order) : co_await relayer_.send(order);
    if (!reply.reached)
        throw ApiError(drogon::k502BadGateway,
                       "transfer_unknown",
                       "We could not confirm this transfer. Check the activity list before sending again.");
    if (reply.hash.empty())
    {
        co_await transfers_.setStatus(transfer.id, "failed");
        throw ApiError(drogon::k409Conflict, "transfer_rejected", reply.message);
    }
    transfer.hash = reply.hash;
    co_await transfers_.setHash(transfer.id, reply.hash);
    co_return transfer;
}

drogon::Task<Transfer> FeeService::swap(int64_t userId, Wallet wallet, Json::Value body)
{
    if (!isGasless(homeNetwork()))
        throw paused();
    Transfer transfer{core::id::next(),
                      homeNetwork().chainId,
                      stringField(body, "op"),
                      "USDT",
                      kSwapRouter,
                      stringField(body, "amount"),
                      body["nonce"].isInt64() ? body["nonce"].asInt64() : -1,
                      "pending",
                      nowMs(),
                      stringField(body, "op"),
                      stringField(body, "networkFee"),
                      "0"};
    transfer.type = "swap";
    transfer.toAsset = stringField(body, "toAsset");
    transfer.toAmount = stringField(body, "toAmount");
    const auto data = stringField(body, "data");
    if (!isHexText(transfer.opHash, 66, 66) || !isAmount(transfer.amount) || transfer.amount == "0" || transfer.nonce < 0 ||
        !isHexText(stringField(body, "signature"), 132, 132) || transfer.toAsset == "USDT" ||
        !findCoin(transfer.chainId, transfer.toAsset) || !isAmount(transfer.toAmount) || !isHexText(data, 10, kMaxSwapData) ||
        data.size() % 2 != 0)
        throw ApiError(drogon::k400BadRequest, "invalid_transfer", "This swap is not valid");
    const auto networkFee = feeField(body, "networkFee");
    takeTurn(userId);

    const auto state = co_await chainState(wallet.address, true);
    if (networkFee < state.cost || networkFee > kMaxNetworkFee)
        throw ApiError(drogon::k409Conflict, "fee_changed", "The fee has changed. Check the swap again.");

    Json::Value order;
    order["op"] = transfer.opHash;
    order["sender"] = wallet.address;
    order["amount"] = transfer.amount;
    order["fee"] = unitsToText(networkFee);
    order["nonce"] = std::to_string(transfer.nonce);
    order["signature"] = stringField(body, "signature");
    order["data"] = data;
    if (body["authorization"].isObject())
        order["authorization"] = body["authorization"];
    co_return co_await relay(wallet, transfer, order, state.operationNonce, true);
}
}
