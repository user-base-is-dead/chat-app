#include "features/buysell/wallet/swap/SwapService.h"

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

constexpr auto kHost = "https://aggregator-api.kyberswap.com";
constexpr size_t kMaxSummary = 200000;
constexpr int kMaxSlippage = 500;

const std::string kRouter = "0x6131b5fae19ea4f9d964eac0408e4408b66337b5";
const std::string kNative = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";

const std::map<int, std::string> kChains = {{1, "ethereum"}, {56, "bsc"}, {137, "polygon"}, {42161, "arbitrum"}, {8453, "base"}, {10, "optimism"}, {43114, "avalanche"}, {59144, "linea"}, {5000, "mantle"}, {146, "sonic"}, {80094, "berachain"}, {130, "unichain"}, {999, "hyperevm"}, {9745, "plasma"}, {534352, "scroll"}, {324, "zksync"}};

ApiError unavailable()
{
    return ApiError(drogon::k502BadGateway, "swap_unavailable", "Swaps are not reachable right now. Try again.");
}

const std::string &chainName(int chainId)
{
    const auto it = kChains.find(chainId);
    if (it == kChains.end() || !findNetwork(chainId) || chainId == 324)
        throw ApiError(drogon::k400BadRequest, "swap_network", "Swaps are not available on this network");
    return it->second;
}

int chainOf(const Json::Value &body)
{
    return body["chainId"].isInt() ? body["chainId"].asInt() : 0;
}

std::string tokenOf(int chainId, const std::string &asset)
{
    const auto *coin = findCoin(chainId, asset);
    if (!coin)
        throw ApiError(drogon::k400BadRequest, "invalid_asset", "This coin is not supported on this network");
    return coin->contract.empty() ? kNative : coin->contract;
}

Json::Value withBlock(const Json::Value &first, const char *block)
{
    Json::Value params(Json::arrayValue);
    params.append(first);
    if (block)
        params.append(block);
    return params;
}
}

Json::Value swapNetworks()
{
    Json::Value list(Json::arrayValue);
    for (const auto &[chainId, name] : kChains)
    {
        if (chainId != 324 && findNetwork(chainId))
            list.append(chainId);
    }
    return list;
}

drogon::Task<Json::Value> SwapService::quote(Wallet wallet, Json::Value body)
{
    const auto chainId = chainOf(body);
    const auto name = chainName(chainId);
    const auto from = tokenOf(chainId, stringField(body, "from"));
    const auto to = tokenOf(chainId, stringField(body, "to"));
    const auto amount = stringField(body, "amount");
    if (!isAmount(amount) || amount == "0" || from == to)
        throw ApiError(drogon::k400BadRequest, "invalid_amount", "Enter a valid amount");
    Json::Value reply;
    try
    {
        const auto answer = co_await http_.get(kHost, "/" + name + "/api/v1/routes?tokenIn=" + from + "&tokenOut=" + to + "&amountIn=" + amount);
        if (answer.status == 400 || answer.status == 422)
            throw ApiError(drogon::k409Conflict, "no_route", "No swap was found for this amount");
        const auto &summary = answer.json["data"]["routeSummary"];
        if (answer.status != 200 || !summary.isObject() || lowerText(answer.json["data"]["routerAddress"].asString()) != kRouter)
            throw unavailable();
        reply["summary"] = summary;
        reply["amountOut"] = numberText(summary["amountOut"]);
        reply["usdIn"] = summary["amountInUsd"].asString();
        reply["usdOut"] = summary["amountOutUsd"].asString();
        reply["gas"] = numberText(summary["gas"]);
        reply["allowance"] = "0x0";
        if (from != kNative)
        {
            Json::Value call;
            call["to"] = from;
            call["data"] = "0xdd62ed3e" + paddedWord(lowerText(wallet.address)) + paddedWord(kRouter);
            const auto result = co_await chain_.call(*findNetwork(chainId), ChainCall{"eth_call", withBlock(call, "latest")});
            if (!result.error.empty() || !isHexText(result.value.asString(), 3, 66))
                throw unavailable();
            reply["allowance"] = result.value.asString();
        }
    }
    catch (const ChainUnavailable &)
    {
        throw unavailable();
    }
    co_return reply;
}

drogon::Task<Json::Value> SwapService::build(Wallet wallet, Json::Value body)
{
    const auto name = chainName(chainOf(body));
    const auto slippage = body["slippage"].isInt() ? body["slippage"].asInt() : 100;
    if (!body["summary"].isObject() || compactJson(body["summary"]).size() > kMaxSummary || slippage < 10 || slippage > kMaxSlippage)
        throw ApiError(drogon::k400BadRequest, "invalid_swap", "This swap is not valid");
    Json::Value order;
    order["routeSummary"] = body["summary"];
    order["sender"] = wallet.address;
    order["recipient"] = wallet.address;
    order["slippageTolerance"] = slippage;
    order["skipSimulateTx"] = true;
    order["source"] = "wallet";
    Json::Value reply;
    try
    {
        const auto answer = co_await http_.post(kHost, "/" + name + "/api/v1/route/build", compactJson(order));
        const auto &data = answer.json["data"];
        if (answer.status != 200 || !data.isObject() || lowerText(data["routerAddress"].asString()) != kRouter)
            throw ApiError(drogon::k409Conflict, "swap_changed", "The price changed. Try again.");
        reply["to"] = kRouter;
        reply["data"] = lowerText(data["data"].asString());
        reply["value"] = numberText(data["transactionValue"]);
        reply["amountOut"] = numberText(data["amountOut"]);
    }
    catch (const ChainUnavailable &)
    {
        throw unavailable();
    }
    co_return reply;
}

drogon::Task<Json::Value> SwapService::prepare(Wallet wallet, Json::Value body)
{
    const auto chainId = chainOf(body);
    chainName(chainId);
    const auto to = stringField(body, "to");
    const auto data = stringField(body, "data");
    const auto value = stringField(body, "value");
    if (!isAddress(to) || !isHexText(data, 10, 40000) || !isHexText(value, 3, 66))
        throw ApiError(drogon::k400BadRequest, "invalid_swap", "This swap is not valid");
    Json::Value transaction;
    transaction["from"] = wallet.address;
    transaction["to"] = to;
    transaction["data"] = data;
    transaction["value"] = value;
    std::vector<ChainCall> calls;
    calls.push_back(ChainCall{"eth_getTransactionCount", withBlock(wallet.address, "pending")});
    calls.push_back(ChainCall{"eth_gasPrice", Json::Value(Json::arrayValue)});
    calls.push_back(ChainCall{"eth_estimateGas", withBlock(transaction, nullptr)});
    std::vector<ChainResult> results;
    try
    {
        results = co_await chain_.callAll(*findNetwork(chainId), std::move(calls));
    }
    catch (const ChainUnavailable &)
    {
        throw unavailable();
    }
    if (!results[2].error.empty())
    {
        LOG_WARN << "Swap estimate refused: " << results[2].error;
        throw ApiError(drogon::k409Conflict, "swap_refused", "The network would refuse this swap. Check your balance for the fee, or allow a bigger price change.");
    }
    Json::Value reply;
    const char *names[] = {"nonce", "gasPrice", "gas"};
    for (int i = 0; i < 3; ++i)
    {
        if (!results[i].error.empty() || !isHexText(results[i].value.asString(), 3, 66))
            throw unavailable();
        reply[names[i]] = results[i].value.asString();
    }
    co_return reply;
}
}
