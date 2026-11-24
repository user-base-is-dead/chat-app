#include "features/buysell/wallet/activity/TransferService.h"

#include <algorithm>
#include <map>
#include <mutex>
#include <optional>

#include <drogon/drogon.h>

#include "core/http/ApiError.h"
#include "core/id/Snowflake.h"
#include "features/buysell/wallet/activity/OtherSync.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/ListedTokens.h"
#include "features/buysell/wallet/chain/Network.h"
#include "features/buysell/wallet/chain/others/AddressCode.h"
#include "features/buysell/wallet/chain/others/OtherChain.h"
#include "features/buysell/wallet/swap/BridgeService.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;
using core::http::stringField;

constexpr int kListLimit = 50;
constexpr int kOpenLimit = 50;
constexpr size_t kMaxRaw = 40000;
constexpr size_t kMaxOtherRaw = 60000;
constexpr size_t kMaxMemo = 100;
constexpr int64_t kOtherEveryMs = 8000;

std::mutex askedMutex;
std::map<int64_t, int64_t> askedAt;
constexpr int64_t kSettleAfterMs = 2 * 60 * 1000;

const std::string kOperationEvent = "0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f";

bool contains(const std::string &text, const char *part)
{
    return text.find(part) != std::string::npos;
}

bool isOtherHash(const std::string &value)
{
    return value.size() >= 40 && value.size() <= 100 &&
           value.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=_-") == std::string::npos;
}

bool askNow(int64_t transferId)
{
    std::lock_guard lock(askedMutex);
    if (askedAt.size() > 10000)
        askedAt.clear();
    auto &last = askedAt[transferId];
    if (nowMs() - last < kOtherEveryMs)
        return false;
    last = nowMs();
    return true;
}

drogon::Task<> follow(Transfer transfer)
{
    try
    {
        auto next = co_await BridgeService().progress(transfer);
        if (next.status == transfer.toStatus || next.status == "pending")
            co_return;
        if (!isOtherHash(next.hash))
            next.hash = "";
        co_await TransferRepository().setArrival(transfer.id, next.status, next.hash);
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Bridge check failed: " << error.what();
    }
}

void followBridges(const std::vector<Transfer> &transfers)
{
    for (const auto &transfer : transfers)
    {
        const bool open = transfer.toStatus == "pending" || transfer.toStatus == "returning";
        if (transfer.type == "bridge" && transfer.status == "done" && open && askNow(transfer.id))
            drogon::async_run([transfer]() -> drogon::Task<> { co_await follow(transfer); });
    }
}

bool operationDone(const Json::Value &receipt, const std::string &opHash)
{
    for (const auto &log : receipt["logs"])
    {
        if (lowerText(log["address"].asString()) != lowerText(kEntryPoint) || log["topics"].size() < 2 ||
            log["topics"][0].asString() != kOperationEvent || log["topics"][1].asString() != opHash)
            continue;
        const auto data = log["data"].asString();
        return data.size() >= 2 + 128 && data[2 + 127] == '1';
    }
    return false;
}

Json::Value summaryJson(const SummaryRow &row)
{
    Json::Value json;
    json["month"] = row.month;
    json["chainId"] = row.chainId;
    json["asset"] = row.asset;
    json["feeAsset"] = row.feeAsset;
    json["received"] = row.received;
    json["sent"] = row.sent;
    json["fees"] = row.fees;
    return json;
}

Json::Value movementJson(const Movement &movement)
{
    Json::Value json;
    json["id"] = std::to_string(movement.id);
    json["chainId"] = movement.chainId;
    json["direction"] = movement.direction;
    json["hash"] = movement.hash;
    json["asset"] = movement.asset;
    json["peer"] = movement.peer;
    json["amount"] = movement.amount;
    json["status"] = "done";
    json["createdAt"] = static_cast<Json::Int64>(movement.createdAt);
    return json;
}

bool isExactKind(const std::string &kind)
{
    return kind == "utxo" || kind == "ripple" || kind == "cosmos" || kind == "algorand";
}

ApiError unknownOutcome()
{
    return ApiError(drogon::k502BadGateway,
                    "transfer_unknown",
                    "We could not confirm this transfer. Check its status before sending again.");
}

bool refusedForSure(const std::string &error)
{
    const auto text = lowerText(error);
    for (const char *part : {"insufficient funds", "underpriced", "intrinsic gas", "gas limit", "nonce too low", "nonce too high", "invalid sender",
                             "fee cap less than", "less than block base fee", "exceeds the configured cap", "invalid chain", "oversized data"})
    {
        if (contains(text, part))
            return true;
    }
    return false;
}

std::optional<std::string> paidFee(const Json::Value &receipt)
{
    const auto gas = hexToUnits(receipt["gasUsed"].asString());
    const auto price = hexToUnits(receipt["effectiveGasPrice"].asString());
    if (!gas || !price || *gas == 0 || *price == 0)
        return std::nullopt;
    auto fee = *gas * *price;
    if (receipt["l1Fee"].isString())
    {
        const auto extra = hexToUnits(receipt["l1Fee"].asString());
        if (!extra)
            return std::nullopt;
        fee += *extra;
    }
    return unitsToText(fee);
}

std::string receiptStatus(const Json::Value &receipt, const Transfer &transfer)
{
    if (hexToInt(receipt["status"]) != 1)
        return "failed";
    if (transfer.opHash.empty())
        return "done";
    return operationDone(receipt, transfer.opHash) ? "done" : "failed";
}
}

Json::Value toJson(const Transfer &transfer)
{
    Json::Value json;
    json["id"] = std::to_string(transfer.id);
    json["chainId"] = transfer.chainId;
    json["feeAsset"] = transfer.feeAsset;
    json["hash"] = transfer.hash == transfer.opHash ? "" : transfer.hash;
    json["asset"] = transfer.asset;
    json["direction"] = "out";
    json["peer"] = transfer.recipient;
    json["amount"] = transfer.amount;
    json["networkFee"] = transfer.networkFee;
    json["serviceFee"] = transfer.serviceFee;
    json["memo"] = transfer.memo;
    json["type"] = transfer.type;
    json["toAsset"] = transfer.toAsset;
    json["toAmount"] = transfer.toAmount;
    json["toChainId"] = transfer.toChainId;
    json["toStatus"] = transfer.toStatus;
    json["toHash"] = transfer.toHash;
    const auto *network = findNetwork(transfer.chainId);
    json["feeExact"] = transfer.feeExact || (transfer.status == "done" && network && isExactKind(network->kind));
    json["status"] = transfer.status;
    json["createdAt"] = static_cast<Json::Int64>(transfer.createdAt);
    return json;
}

drogon::Task<Transfer> TransferService::send(Wallet wallet, Json::Value body)
{
    const auto raw = stringField(body, "rawTransaction");
    Transfer transfer{core::id::next(),
                      body["chainId"].isInt() ? body["chainId"].asInt() : 0,
                      stringField(body, "hash"),
                      stringField(body, "asset"),
                      stringField(body, "recipient"),
                      stringField(body, "amount"),
                      body["nonce"].isInt64() ? body["nonce"].asInt64() : -1,
                      "pending",
                      nowMs(),
                      "",
                      stringField(body, "networkFee"),
                      "0",
                      ""};
    const auto *network = findNetwork(transfer.chainId);
    if (!network || !findCoin(transfer.chainId, transfer.asset))
        throw ApiError(drogon::k400BadRequest, "invalid_transfer", "This transfer is not valid");
    transfer.feeAsset = network->native;
    const bool other = network->kind != "evm";
    const auto type = body.get("type", "transfer").asString();
    if (!other && (type == "approve" || type == "swap"))
    {
        transfer.type = type;
        transfer.toAsset = body.get("toAsset", "").asString();
        transfer.toAmount = body.get("toAmount", "0").asString();
        if (!findCoin(transfer.chainId, transfer.toAsset) || !isAmount(transfer.toAmount))
            throw ApiError(drogon::k400BadRequest, "invalid_transfer", "This swap is not valid");
    }
    if (!other && type == "bridge")
    {
        transfer.type = type;
        transfer.toAsset = transfer.asset;
        transfer.toAmount = body.get("toAmount", "0").asString();
        transfer.toChainId = body["toChainId"].isInt() ? body["toChainId"].asInt() : 0;
        transfer.toStatus = "pending";
        if (transfer.asset != "USDT" || !canBridge(transfer.chainId, transfer.toChainId) || !isAmount(transfer.toAmount))
            throw ApiError(drogon::k400BadRequest, "invalid_transfer", "This swap is not valid");
    }
    transfer.memo = other ? body.get("memo", "").asString() : "";
    if (other && (raw.empty() || raw.size() > kMaxOtherRaw || !isOtherHash(transfer.hash) ||
                  !isCoinAddress(transfer.chainId, transfer.recipient) || !isAmount(transfer.amount) ||
                  !isAmount(transfer.networkFee) || transfer.nonce < 0 || transfer.memo.size() > kMaxMemo))
        throw ApiError(drogon::k400BadRequest, "invalid_transfer", "This transfer is not valid");
    if (!other && (!isHexText(raw, 20, kMaxRaw) || !isHexText(transfer.hash, 66, 66) || !isAddress(transfer.recipient) ||
        !isAmount(transfer.amount) || !isAmount(transfer.networkFee) || transfer.nonce < 0))
        throw ApiError(drogon::k400BadRequest, "invalid_transfer", "This transfer is not valid");

    const bool added = co_await transfers_.add(wallet.id, transfer);
    if (!added)
    {
        const auto existing = co_await transfers_.find(wallet.id, transfer.hash);
        if (existing)
        {
            if (existing->status == "failed")
                throw ApiError(drogon::k409Conflict, "transfer_rejected", "This transfer failed. Check it again before sending.");
            if (existing->status == "pending" && existing->type == transfer.type)
                co_await repeat(*network, raw);
            co_return *existing;
        }
        throw ApiError(drogon::k409Conflict, "transfer_exists", "This transfer was already sent");
    }

    if (other)
    {
        co_await broadcast(*network, transfer, raw);
        co_return transfer;
    }
    ChainResult result;
    try
    {
        result = co_await chain_.call(*network, ChainCall{"eth_sendRawTransaction", oneParam(raw)});
    }
    catch (const ChainUnavailable &)
    {
        throw unknownOutcome();
    }
    if (result.error.empty() || contains(result.error, "already known"))
        co_return transfer;
    const auto refused = co_await refusal(*network, transfer.hash, result.error);
    if (refused.empty())
        co_return transfer;
    co_await transfers_.setStatus(transfer.id, "failed");
    throw ApiError(drogon::k409Conflict, "transfer_rejected", refused);
}

drogon::Task<> TransferService::repeat(Network network, std::string raw)
{
    try
    {
        if (network.kind == "evm")
            co_await chain_.call(network, ChainCall{"eth_sendRawTransaction", oneParam(raw)});
        else
            co_await otherChain(network.kind)->send(network, raw);
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Repeated transfer on " << network.name << " was not taken: " << error.what();
    }
}

drogon::Task<std::string> TransferService::refusal(Network network, std::string hash, std::string error)
{
    LOG_WARN << "Transfer on " << network.name << " answered: " << error;
    ChainResult found;
    try
    {
        found = co_await chain_.call(network, ChainCall{"eth_getTransactionByHash", oneParam(hash)});
    }
    catch (const ChainUnavailable &)
    {
        throw unknownOutcome();
    }
    if (found.value.isObject())
        co_return "";
    if (!found.error.empty() || !refusedForSure(error))
        throw unknownOutcome();
    if (contains(lowerText(error), "insufficient funds"))
        co_return "Not enough balance for this transfer and its network fee";
    if (contains(lowerText(error), "nonce too low"))
        co_return "Another transfer was sent first. Check this transfer again.";
    co_return "The network rejected this transfer";
}

drogon::Task<Json::Value> TransferService::one(Wallet wallet, std::string hash)
{
    Json::Value reply;
    reply["items"] = Json::Value(Json::arrayValue);
    reply["listed"] = Json::Value(Json::arrayValue);
    reply["seen"] = "no";
    const auto found = co_await transfers_.findSent(wallet.id, hash);
    if (!found)
        co_return reply;
    std::vector<Transfer> transfers{*found};
    co_await update(wallet, &transfers);
    auto &transfer = transfers.front();
    const auto network = *findNetwork(transfer.chainId);
    reply["items"].append(toJson(transfer));
    reply["seen"] = transfer.status == "pending" ? "unknown" : "yes";
    if (transfer.status == "pending" && network.kind == "evm" && transfer.hash != transfer.opHash)
    {
        try
        {
            const auto known = co_await chain_.call(network, ChainCall{"eth_getTransactionByHash", oneParam(transfer.hash)});
            if (known.error.empty())
                reply["seen"] = known.value.isObject() ? "yes" : "no";
        }
        catch (const ChainUnavailable &)
        {
            reply["seen"] = "unknown";
        }
    }
    co_return reply;
}

drogon::Task<> TransferService::update(Wallet wallet, std::vector<Transfer> *transfers)
{
    co_await findHashes(transfers);
    for (const auto &network : networks())
    {
        if (network.kind == "evm")
            co_await settle(wallet, network, transfers);
        else
            co_await settleOther(network, transfers);
    }
    followBridges(*transfers);
}

drogon::Task<Json::Value> TransferService::activity(Wallet wallet, HistoryFilter filter)
{
    auto open = co_await transfers_.open(wallet.id, kOpenLimit);
    co_await update(wallet, &open);
    syncOthers(wallet);
    std::vector<Transfer> transfers;
    if (filter.direction != "in")
        transfers = co_await transfers_.list(wallet.id, filter, kListLimit);
    const auto movements = co_await movements_.listOwn(wallet.id, filter, kListLimit);
    const auto changes = co_await movements_.lastDay(wallet.id);

    std::vector<Json::Value> items;
    for (const auto &transfer : transfers)
        items.push_back(toJson(transfer));
    for (const auto &movement : movements)
        items.push_back(movementJson(movement));
    std::sort(items.begin(), items.end(), [](const Json::Value &a, const Json::Value &b) {
        return a["createdAt"].asInt64() > b["createdAt"].asInt64();
    });

    Json::Value reply;
    reply["more"] = items.size() > kListLimit || transfers.size() == kListLimit || movements.size() == kListLimit;
    reply["changes"] = Json::Value(Json::arrayValue);
    for (const auto &change : changes)
    {
        Json::Value item;
        item["at"] = static_cast<Json::Int64>(change.at);
        item["chainId"] = change.chainId;
        item["asset"] = change.asset;
        item["amount"] = change.amount;
        reply["changes"].append(item);
    }
    reply["listed"] = Json::Value(Json::arrayValue);
    for (const auto &item : items)
    {
        for (const char *field : {"asset", "toAsset"})
        {
            const auto *token = listedById(item[field].asString());
            if (token)
                reply["listed"].append(toJson(*token));
        }
    }
    reply["items"] = Json::Value(Json::arrayValue);
    for (size_t i = 0; i < items.size() && i < kListLimit; ++i)
        reply["items"].append(items[i]);
    co_return reply;
}

drogon::Task<Json::Value> TransferService::summary(Wallet wallet, HistoryFilter filter, std::string timezone)
{
    const auto summary = co_await summaries_.summary(wallet.id, filter, timezone);
    Json::Value reply;
    reply["firstAt"] = static_cast<Json::Int64>(summary.firstAt);
    reply["rows"] = Json::Value(Json::arrayValue);
    for (const auto &row : summary.rows)
        reply["rows"].append(summaryJson(row));
    co_return reply;
}

drogon::Task<> TransferService::findHashes(std::vector<Transfer> *transfers)
{
    for (auto &transfer : *transfers)
    {
        if (transfer.status != "pending" || transfer.opHash.empty() || transfer.hash != transfer.opHash)
            continue;
        const auto reply = co_await relayer_.sentHash(transfer.opHash);
        if (!reply.reached)
            co_return;
        if (!reply.hash.empty())
        {
            transfer.hash = reply.hash;
            co_await transfers_.setHash(transfer.id, reply.hash);
        }
        else if (nowMs() - transfer.createdAt > kSettleAfterMs)
        {
            transfer.status = "failed";
            co_await transfers_.setStatus(transfer.id, "failed");
        }
    }
}

drogon::Task<> TransferService::broadcast(Network network, Transfer transfer, std::string raw)
{
    std::string refused;
    try
    {
        co_await otherChain(network.kind)->send(network, raw);
        co_return;
    }
    catch (const TransferRejected &error)
    {
        refused = error.what();
    }
    catch (const ChainUnavailable &)
    {
        throw unknownOutcome();
    }
    LOG_WARN << "Transfer on " << network.name << " rejected: " << refused;
    co_await transfers_.setStatus(transfer.id, "failed");
    throw ApiError(drogon::k409Conflict, "transfer_rejected", "The network rejected this transfer");
}

drogon::Task<> TransferService::settleOther(Network network, std::vector<Transfer> *transfers)
{
    for (auto &transfer : *transfers)
    {
        if (transfer.chainId != network.chainId || transfer.status != "pending" || !askNow(transfer.id))
            continue;
        OtherStatus next;
        try
        {
            next = co_await otherChain(network.kind)->status(network, transfer.hash, nowMs() - transfer.createdAt);
        }
        catch (const ChainUnavailable &)
        {
            co_return;
        }
        if (!next.hash.empty() && next.hash != transfer.hash)
        {
            transfer.hash = next.hash;
            co_await transfers_.setHash(transfer.id, next.hash);
        }
        if (next.status == "pending")
            continue;
        transfer.status = next.status;
        co_await transfers_.setStatus(transfer.id, next.status);
    }
}

drogon::Task<> TransferService::settle(Wallet wallet, Network network, std::vector<Transfer> *transfers)
{
    std::vector<size_t> waiting;
    std::vector<ChainCall> calls;
    for (size_t i = 0; i < transfers->size(); ++i)
    {
        const auto &transfer = (*transfers)[i];
        if (transfer.chainId != network.chainId || transfer.status != "pending" || transfer.hash == transfer.opHash)
            continue;
        waiting.push_back(i);
        calls.push_back(ChainCall{"eth_getTransactionReceipt", oneParam(transfer.hash)});
    }
    if (waiting.empty())
        co_return;
    auto countParams = oneParam(wallet.address);
    countParams.append("latest");
    calls.push_back(ChainCall{"eth_getTransactionCount", countParams});
    calls.push_back(operationNonceCall(wallet.address));

    std::vector<ChainResult> results;
    try
    {
        results = co_await chain_.callAll(network, std::move(calls));
    }
    catch (const ChainUnavailable &)
    {
        co_return;
    }

    const auto usedCount = hexToInt(results[waiting.size()].value);
    const auto usedOperations = hexToInt(results[waiting.size() + 1].value);
    for (size_t i = 0; i < waiting.size(); ++i)
    {
        auto &transfer = (*transfers)[waiting[i]];
        const auto &result = results[i];
        if (!result.error.empty())
            continue;
        const auto used = transfer.opHash.empty() ? usedCount : usedOperations;
        std::string next;
        if (result.value.isObject())
            next = receiptStatus(result.value, transfer);
        else if (used > transfer.nonce && nowMs() - transfer.createdAt > kSettleAfterMs)
            next = "failed";
        if (next.empty())
            continue;
        transfer.status = next;
        co_await transfers_.setStatus(transfer.id, next);
        if (!transfer.opHash.empty())
        {
            if (next == "failed")
                transfer.networkFee = transfer.serviceFee = "0";
        }
        else
        {
            const auto paid = result.value.isObject() ? paidFee(result.value) : std::optional<std::string>("0");
            if (!paid)
                continue;
            transfer.networkFee = *paid;
        }
        transfer.feeExact = true;
        co_await transfers_.setPaid(transfer.id, transfer.networkFee, transfer.serviceFee);
    }
}
}
