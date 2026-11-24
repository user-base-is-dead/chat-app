#include "features/buysell/wallet/swap/BridgeService.h"

#include <map>

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;
using core::http::stringField;

constexpr auto kHost = "https://app.across.to";
constexpr auto kAsset = "USDT";
constexpr int kTron = 1000001950;
constexpr int64_t kTronCode = 728126428;
constexpr int kMaxExclusive = 60;

const std::string kNobody = "0x0000000000000000000000000000000000000000";

const std::map<int, std::string> kPools = {{1, "0x5c7bcd6e7de5423a257d81b442095a1a6ced35c5"},
                                           {10, "0x6f26bf09b1c792e3228e5467807a900a503c0281"},
                                           {56, "0x4e8e101924ede233c13e2d8622dc8aed2872d505"},
                                           {137, "0x9295ee1d8c5b022be115a2ad3c30c72e34e7f096"},
                                           {8453, "0x09aea4b2242abc8bb4bb78d537a67a245a7bec64"},
                                           {42161, "0xe35e9842fceaca96570b734083f4a58e8f7c5f2a"},
                                           {43114, "0xfe9d541c92e4e90437c7152a00244886de37a658"}};

ApiError unavailable()
{
    return ApiError(drogon::k502BadGateway, "swap_unavailable", "Swaps are not reachable right now. Try again.");
}

int chainField(const Json::Value &body, const char *name)
{
    return body[name].isInt() ? body[name].asInt() : 0;
}

std::string codeOf(int chainId)
{
    return std::to_string(chainId == kTron ? kTronCode : chainId);
}

std::string relayerOf(const Json::Value &value)
{
    const auto text = lowerText(value.isString() ? value.asString() : "");
    return isHexText(text, 42, 42) ? text : kNobody;
}

std::string refusal(const std::string &code)
{
    if (code == "AMOUNT_TOO_LOW")
        return "This amount is too small for this route";
    if (code == "AMOUNT_TOO_HIGH")
        return "This amount is too big for this route right now";
    return "No route was found for this amount";
}

std::string firstText(const Json::Value &json, const char *first, const char *second)
{
    if (json[first].isString())
        return json[first].asString();
    return json[second].isString() ? json[second].asString() : "";
}
}

bool canBridge(int fromChainId, int toChainId)
{
    return fromChainId != toChainId && kPools.contains(fromChainId) && (kPools.contains(toChainId) || toChainId == kTron) &&
           findNetwork(fromChainId) && findNetwork(toChainId) && findCoin(fromChainId, kAsset) && findCoin(toChainId, kAsset);
}

Json::Value bridgeNetworks()
{
    Json::Value json;
    json["from"] = Json::Value(Json::arrayValue);
    json["to"] = Json::Value(Json::arrayValue);
    for (const auto &[chainId, pool] : kPools)
    {
        if (!findNetwork(chainId) || !findCoin(chainId, kAsset))
            continue;
        json["from"].append(chainId);
        json["to"].append(chainId);
    }
    if (findNetwork(kTron) && findCoin(kTron, kAsset))
        json["to"].append(kTron);
    return json;
}

drogon::Task<Json::Value> BridgeService::quote(Wallet wallet, Json::Value body)
{
    const auto from = chainField(body, "chainId");
    const auto to = chainField(body, "toChainId");
    const auto amount = stringField(body, "amount");
    if (!canBridge(from, to))
        throw ApiError(drogon::k400BadRequest, "swap_network", "Swaps are not available between these networks");
    if (!isAmount(amount) || amount == "0")
        throw ApiError(drogon::k400BadRequest, "invalid_amount", "Enter a valid amount");
    const auto input = findCoin(from, kAsset)->contract;
    const auto output = findCoin(to, kAsset)->contract;
    Json::Value reply;
    try
    {
        const auto answer = co_await http_.get(kHost,
                                               "/api/suggested-fees?inputToken=" + input + "&outputToken=" + output + "&originChainId=" + codeOf(from) +
                                                   "&destinationChainId=" + codeOf(to) + "&amount=" + amount + "&allowUnmatchedDecimals=true");
        const auto &data = answer.json;
        if (answer.status >= 400 && answer.status < 500 && answer.status != 429)
        {
            LOG_WARN << "Bridge quote refused: " << answer.text.substr(0, 300);
            throw ApiError(drogon::k409Conflict, "no_route", refusal(data["code"].asString()));
        }
        if (answer.status != 200 || !data.isObject() || !isAmount(numberText(data["outputAmount"])) ||
            lowerText(data["spokePoolAddress"].asString()) != kPools.at(from))
            throw unavailable();
        if (data["isAmountTooLow"].asBool())
            throw ApiError(drogon::k409Conflict, "no_route", refusal("AMOUNT_TOO_LOW"));
        reply["amountOut"] = numberText(data["outputAmount"]);
        reply["quotedAt"] = static_cast<Json::Int64>(numberOf(data["timestamp"]));
        reply["deadline"] = static_cast<Json::Int64>(numberOf(data["fillDeadline"]));
        reply["seconds"] = static_cast<Json::Int64>(numberOf(data["estimatedFillTimeSec"]));
        const auto exclusive = numberOf(data["exclusivityDeadline"]);
        const bool open = exclusive <= 0 || exclusive > kMaxExclusive;
        reply["relayer"] = open ? kNobody : relayerOf(data["exclusiveRelayer"]);
        reply["exclusive"] = static_cast<Json::Int64>(reply["relayer"].asString() == kNobody ? 0 : exclusive);

        Json::Value call;
        call["to"] = input;
        call["data"] = "0xdd62ed3e" + paddedWord(lowerText(wallet.address)) + paddedWord(kPools.at(from));
        Json::Value params(Json::arrayValue);
        params.append(call);
        params.append("latest");
        const auto result = co_await chain_.call(*findNetwork(from), ChainCall{"eth_call", params});
        if (!result.error.empty() || !isHexText(result.value.asString(), 3, 66))
            throw unavailable();
        reply["allowance"] = result.value.asString();
    }
    catch (const ChainUnavailable &)
    {
        throw unavailable();
    }
    co_return reply;
}

drogon::Task<BridgeProgress> BridgeService::progress(Transfer transfer)
{
    const auto answer = co_await http_.get(kHost, "/api/deposit/status?originChainId=" + codeOf(transfer.chainId) + "&depositTxnRef=" + transfer.hash);
    if (answer.status != 200 || !answer.json.isObject())
        co_return BridgeProgress{"pending", ""};
    const auto status = answer.json["status"].asString();
    if (status == "filled")
        co_return BridgeProgress{"done", firstText(answer.json, "fillTxnRef", "fillTx")};
    if (status == "refunded")
        co_return BridgeProgress{"returned", firstText(answer.json, "depositRefundTxnRef", "depositRefundTxHash")};
    co_return BridgeProgress{status == "expired" ? "returning" : "pending", ""};
}
}
