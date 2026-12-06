#include "features/buysell/wallet/swap/RouteService.h"

#include <algorithm>
#include <cctype>
#include <map>
#include <set>

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/Network.h"
#include "features/buysell/wallet/chain/others/AddressCode.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;
using core::http::stringField;

constexpr auto kLifi = "https://li.quest";
constexpr int kTron = 1000001950;
constexpr int kSolana = 1000005010;
constexpr int64_t kTronCode = 728126428;
constexpr int64_t kSolanaCode = 1151111081099710;
constexpr int kMinSlippage = 10;
constexpr int kMaxSlippage = 300;
constexpr size_t kMaxData = 40000;
constexpr int kThorUnits = 8;

const std::string kDiamond = "0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae";
const std::map<int, std::string> kOwnDiamonds = {{59144, "0xde1e598b81620773454588b85d6b5d4eec32573e"},
                                                 {324, "0x341e94069f53234fe6dabef707ad424830525715"},
                                                 {4326, "0x026f252016a7c47cdef1f05a3fc9e20c92a49c37"},
                                                 {4663, "0xb477751b76cf82d00a686a1232f5fcd772414af3"},
                                                 {80094, "0xf909c4ae16622898b885b89d7f839e0244851c66"},
                                                 {130, "0x864b314d4c5a0399368609581d3e8933a63b9232"},
                                                 {1868, "0x864b314d4c5a0399368609581d3e8933a63b9232"},
                                                 {57073, "0x864b314d4c5a0399368609581d3e8933a63b9232"}};
const std::string kNone = "0x0000000000000000000000000000000000000000";
const std::string kTronNone = "T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb";
const std::string kSolanaNone = "11111111111111111111111111111111";
const std::string kThorPath = "/thorchain";
const std::vector<std::string> kThorHosts = {
    "https://gateway.liquify.com/chain/thorchain_api", "https://thorchain.ibs.team/api", "https://rest.cosmos.directory/thorchain"};

const std::map<int, std::set<std::string>> kLifiTargets = {{1, {"ETH", "USDT", "USDC", "DAI", "LINK", "UNI", "AAVE", "SHIB", "PEPE"}},
                                                           {56, {"BNB", "USDT", "USDC"}},
                                                           {137, {"POL", "USDT", "USDC"}},
                                                           {42161, {"ETH", "USDT", "USDC", "ARB"}},
                                                           {8453, {"ETH", "USDC"}},
                                                           {10, {"ETH", "USDC", "OP"}},
                                                           {43114, {"AVAX", "USDT", "USDC"}},
                                                           {100, {"xDAI"}},
                                                           {80094, {"BERA"}},
                                                           {59144, {"ETH"}},
                                                           {324, {"ETH"}},
                                                           {4326, {"ETH"}},
                                                           {4663, {"ETH"}},
                                                           {480, {"ETH"}},
                                                           {130, {"ETH"}},
                                                           {1868, {"ETH"}},
                                                           {57073, {"ETH"}},
                                                           {kSolana, {"SOL", "USDT", "USDC"}},
                                                           {kTron, {"TRX", "USDT"}}};
const std::map<int, std::string> kThorChains = {{1, "ETH"},          {56, "BSC"},         {43114, "AVAX"},      {kTron, "TRON"},      {1000000000, "BTC"}, {1000000020, "LTC"},
                                                {1000000030, "DOGE"}, {1000001440, "XRP"}, {kSolana, "SOL"}, {1100000001, "GAIA"}};
const std::map<int, std::set<std::string>> kThorCoins = {
    {1, {"ETH", "USDT", "USDC"}}, {56, {"BNB", "USDT", "USDC"}}, {43114, {"AVAX", "USDT", "USDC"}}, {kTron, {"TRX", "USDT"}},
    {1000000000, {"BTC"}},       {1000000020, {"LTC"}},         {1000000030, {"DOGE"}},            {1000001440, {"XRP"}},
    {kSolana, {"SOL"}},          {1100000001, {"ATOM"}}};

std::string upperText(std::string text)
{
    std::transform(text.begin(), text.end(), text.begin(), [](unsigned char letter) { return std::toupper(letter); });
    return text;
}

ApiError unavailable()
{
    return ApiError(drogon::k502BadGateway, "swap_unavailable", "Swaps are not reachable right now. Try again.");
}

ApiError noRoute()
{
    return ApiError(drogon::k409Conflict, "no_route", "No route was found for this amount. Try a bigger amount or another coin.");
}

bool listed(const std::map<int, std::set<std::string>> &table, int chainId, const std::string &coin)
{
    const auto it = table.find(chainId);
    return it != table.end() && it->second.contains(coin) && findNetwork(chainId) && findCoin(chainId, coin);
}

int chainField(const Json::Value &body, const char *name)
{
    return body[name].isInt() ? body[name].asInt() : 0;
}

std::string codeOf(int chainId)
{
    return std::to_string(chainId == kTron ? kTronCode : chainId == kSolana ? kSolanaCode : chainId);
}

std::string tokenOf(int chainId, const std::string &coin)
{
    const auto contract = findCoin(chainId, coin)->contract;
    return !contract.empty() ? contract : chainId == kTron ? kTronNone : chainId == kSolana ? kSolanaNone : kNone;
}

std::string addressOf(const Wallet &wallet, int chainId)
{
    const auto *network = findNetwork(chainId);
    if (network && network->kind == "evm")
        return wallet.address;
    const auto it = wallet.addresses.find(chainId);
    if (it == wallet.addresses.end())
        throw ApiError(drogon::k400BadRequest, "no_address", "Turn on this network in this wallet first");
    return it->second;
}

std::string diamondOf(int chainId)
{
    const auto it = kOwnDiamonds.find(chainId);
    return it == kOwnDiamonds.end() ? kDiamond : it->second;
}

std::string thorHash(const std::string &chain, const std::string &id)
{
    if (chain == "SOL")
        return id.size() == 64 ? "" : id;
    if (chain == "XRP" || chain == "GAIA")
        return upperText(id);
    if (chain == "ETH" || chain == "BSC" || chain == "AVAX")
        return "0x" + lowerText(id);
    return lowerText(id);
}

std::string thorAsset(int chainId, const std::string &coin)
{
    auto name = kThorChains.at(chainId) + "." + coin;
    const auto contract = findCoin(chainId, coin)->contract;
    if (!contract.empty())
        name += "-" + contract;
    std::transform(name.begin(), name.end(), name.begin(), [](unsigned char letter) { return std::toupper(letter); });
    return name;
}

std::string scaled(const std::string &amount, int from, int to)
{
    auto value = unitsOf(amount);
    for (int i = from; i < to; ++i)
        value *= 10;
    for (int i = to; i < from; ++i)
        value /= 10;
    return unitsToText(value);
}

}

bool canRoute(const std::string &route, int fromChainId, const std::string &from, int toChainId, const std::string &to)
{
    if (route == "across")
        return from == "USDT" && to == "USDT" && canBridge(fromChainId, toChainId);
    if (route == "lifi")
        return fromChainId != toChainId && kLifiTargets.contains(fromChainId) && findNetwork(fromChainId) && findNetwork(fromChainId)->kind == "evm" &&
               findCoin(fromChainId, from) && listed(kLifiTargets, toChainId, to);
    if (route == "thor")
        return fromChainId == kTron && listed(kThorCoins, fromChainId, from) && listed(kThorCoins, toChainId, to) &&
               (fromChainId != toChainId || from != to);
    return false;
}

Json::Value routeCoins()
{
    const auto table = [](const std::map<int, std::set<std::string>> &coins) {
        Json::Value json(Json::objectValue);
        for (const auto &[chainId, symbols] : coins)
        {
            for (const auto &symbol : symbols)
            {
                if (listed(coins, chainId, symbol))
                    json[std::to_string(chainId)].append(symbol);
            }
        }
        return json;
    };
    Json::Value json;
    json["lifi"] = table(kLifiTargets);
    json["thor"] = table(kThorCoins);
    return json;
}

drogon::Task<Json::Value> RouteService::lifi(Wallet wallet, Json::Value body)
{
    const auto from = chainField(body, "chainId");
    const auto to = chainField(body, "toChainId");
    const auto coin = stringField(body, "from");
    const auto target = stringField(body, "to");
    const auto amount = stringField(body, "amount");
    const auto slippage = body["slippage"].isInt() ? body["slippage"].asInt() : 100;
    if (!canRoute("lifi", from, coin, to, target))
        throw ApiError(drogon::k400BadRequest, "swap_network", "This swap is not possible");
    if (!isAmount(amount) || amount == "0" || slippage < kMinSlippage || slippage > kMaxSlippage)
        throw ApiError(drogon::k400BadRequest, "invalid_amount", "Enter a valid amount");
    const auto input = tokenOf(from, coin);
    Json::Value reply;
    try
    {
        const auto answer = co_await http_.get(
            kLifi,
            "/v1/quote?fromChain=" + codeOf(from) + "&toChain=" + codeOf(to) + "&fromToken=" + input + "&toToken=" + tokenOf(to, target) + "&fromAmount=" + amount +
                "&fromAddress=" + wallet.address + "&toAddress=" + addressOf(wallet, to) + "&slippage=" + (slippage < 100 ? "0.00" : "0.0") +
                std::to_string(slippage < 100 ? slippage / 10 : slippage / 100) + "&allowBridges=near,across&allowDestinationCall=false");
        const auto &data = answer.json;
        if (answer.status == 404 || answer.status == 400 || answer.status == 422)
        {
            LOG_WARN << "Route refused: " << answer.text.substr(0, 200);
            throw noRoute();
        }
        const auto &order = data["transactionRequest"];
        const auto &estimate = data["estimate"];
        if (answer.status != 200 || !order.isObject() || !estimate.isObject() || lowerText(order["to"].asString()) != diamondOf(from) ||
            !isHexText(order["data"].asString(), 10, kMaxData) || !isHexText(order["value"].asString(), 3, 66) ||
            !isAmount(numberText(estimate["toAmount"])) || !isAmount(numberText(estimate["toAmountMin"])))
            throw unavailable();
        reply["amountOut"] = numberText(estimate["toAmount"]);
        reply["least"] = numberText(estimate["toAmountMin"]);
        reply["seconds"] = static_cast<Json::Int64>(numberOf(estimate["executionDuration"]));
        reply["usdIn"] = estimate["fromAmountUSD"].asString();
        reply["usdOut"] = estimate["toAmountUSD"].asString();
        reply["data"] = lowerText(order["data"].asString());
        reply["value"] = order["value"].asString();
        reply["gas"] = isHexText(order["gasLimit"].asString(), 3, 18) ? order["gasLimit"].asString() : "0x0";
        reply["allowance"] = "0x0";
        if (input != kNone)
        {
            Json::Value call;
            call["to"] = input;
            call["data"] = "0xdd62ed3e" + paddedWord(lowerText(wallet.address)) + paddedWord(diamondOf(from));
            Json::Value params(Json::arrayValue);
            params.append(call);
            params.append("latest");
            const auto result = co_await chain_.call(*findNetwork(from), ChainCall{"eth_call", params});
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

drogon::Task<std::string> RouteService::vault()
{
    std::map<std::string, int> seen;
    for (const auto &host : kThorHosts)
    {
        try
        {
            const auto list = co_await http_.getJson(host, kThorPath + "/inbound_addresses");
            for (const auto &item : list)
            {
                if (item["chain"].asString() != "TRON")
                    continue;
                if (item["halted"].asBool() || item["global_trading_paused"].asBool() || item["chain_trading_paused"].asBool())
                    throw ApiError(drogon::k409Conflict, "swap_paused", "Tron swaps are paused right now. Try again later.");
                const auto address = item["address"].asString();
                if (isCoinAddress(kTron, address) && ++seen[address] == 2)
                    co_return address;
            }
        }
        catch (const ChainUnavailable &)
        {
        }
    }
    throw unavailable();
}

drogon::Task<Json::Value> RouteService::thor(Wallet wallet, Json::Value body)
{
    const auto from = chainField(body, "chainId");
    const auto to = chainField(body, "toChainId");
    const auto coin = stringField(body, "from");
    const auto target = stringField(body, "to");
    const auto amount = stringField(body, "amount");
    if (!canRoute("thor", from, coin, to, target))
        throw ApiError(drogon::k400BadRequest, "swap_network", "This swap is not possible");
    if (!isAmount(amount) || amount == "0")
        throw ApiError(drogon::k400BadRequest, "invalid_amount", "Enter a valid amount");
    const auto units = scaled(amount, findCoin(from, coin)->decimals, kThorUnits);
    const auto inbound = co_await vault();
    for (const auto &host : kThorHosts)
    {
        try
        {
            const auto answer = co_await http_.get(host,
                                                   kThorPath + "/quote/swap?from_asset=" + thorAsset(from, coin) + "&to_asset=" + thorAsset(to, target) +
                                                       "&amount=" + units + "&destination=" + addressOf(wallet, to));
            const auto &data = answer.json;
            if (answer.status != 200 || !data["expected_amount_out"].isString())
            {
                LOG_WARN << "Tron route refused: " << answer.text.substr(0, 200);
                if (answer.status >= 400 && answer.status < 500 && answer.status != 404)
                    throw noRoute();
                continue;
            }
            if (data["inbound_address"].asString() != inbound)
                continue;
            if (unitsOf(units) < unitsOf(numberText(data["recommended_min_amount_in"])) || unitsOf(units) <= unitsOf(numberText(data["dust_threshold"])))
                throw ApiError(drogon::k409Conflict, "no_route", "This amount is too small for this route");
            Json::Value reply;
            reply["amountOut"] = numberText(data["expected_amount_out"]);
            reply["vault"] = inbound;
            reply["asset"] = thorAsset(to, target);
            reply["expiry"] = static_cast<Json::Int64>(numberOf(data["expiry"]));
            reply["seconds"] = static_cast<Json::Int64>(numberOf(data["total_swap_seconds"]) + 60);
            co_return reply;
        }
        catch (const ChainUnavailable &)
        {
        }
    }
    throw unavailable();
}

drogon::Task<BridgeProgress> RouteService::lifiProgress(Transfer transfer)
{
    const auto answer = co_await http_.get(kLifi, "/v1/status?txHash=" + transfer.hash + "&fromChain=" + codeOf(transfer.chainId) + "&toChain=" + codeOf(transfer.toChainId));
    if (answer.status != 200 || !answer.json.isObject())
        co_return BridgeProgress{"pending", ""};
    const auto status = answer.json["status"].asString();
    const auto detail = answer.json["substatus"].asString();
    const auto hash = answer.json["receiving"]["txHash"].asString();
    if (status == "DONE")
        co_return BridgeProgress{detail == "REFUNDED" ? "returned" : "done", hash};
    co_return BridgeProgress{status == "FAILED" || detail == "REFUND_IN_PROGRESS" ? "returning" : "pending", ""};
}

drogon::Task<BridgeProgress> RouteService::thorProgress(Transfer transfer)
{
    for (const auto &host : kThorHosts)
    {
        HttpReply answer;
        try
        {
            answer = co_await http_.get(host, kThorPath + "/tx/status/" + upperText(transfer.hash));
        }
        catch (const ChainUnavailable &)
        {
            continue;
        }
        if (answer.status != 200 || !answer.json.isObject())
            continue;
        const bool refund = !answer.json["planned_out_txs"].empty() && answer.json["planned_out_txs"][0]["refund"].asBool();
        for (const auto &item : answer.json["out_txs"])
        {
            const auto id = item["id"].asString();
            if (id.empty() || id.find_first_not_of('0') == std::string::npos || item["chain"].asString() == "THOR")
                continue;
            const bool back = item["memo"].asString().rfind("REFUND", 0) == 0;
            const auto chain = item["chain"].asString();
            co_return BridgeProgress{back ? "returned" : "done", thorHash(chain, id)};
        }
        co_return BridgeProgress{refund ? "returning" : "pending", ""};
    }
    co_return BridgeProgress{"pending", ""};
}

drogon::Task<BridgeProgress> RouteService::progress(Transfer transfer)
{
    if (transfer.route == "lifi")
        co_return co_await lifiProgress(transfer);
    if (transfer.route == "thor")
        co_return co_await thorProgress(transfer);
    co_return co_await BridgeService().progress(transfer);
}
}
