#include "features/buysell/wallet/chain/others/TronChain.h"

#include <algorithm>
#include <map>

#include "core/http/ApiError.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/others/AddressCode.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;

constexpr int64_t kGoneAfterMs = 10 * 60 * 1000;

std::string hexWord(const std::string &amount)
{
    auto value = unitsOf(amount);
    std::string text;
    while (value > 0)
    {
        text.insert(text.begin(), "0123456789abcdef"[static_cast<int>(value % 16)]);
        value /= 16;
    }
    return std::string(64 - text.size(), '0') + text;
}

std::string wordToText(const std::string &word)
{
    const auto value = hexToUnits("0x" + word.substr(0, 64));
    return value ? unitsToText(*value) : "0";
}

Json::Value constantCall(const std::string &owner, const std::string &contract, const std::string &selector, const std::string &parameter)
{
    Json::Value body;
    body["owner_address"] = owner;
    body["contract_address"] = contract;
    body["function_selector"] = selector;
    body["parameter"] = parameter;
    body["visible"] = true;
    return body;
}

Json::Value addressBody(const std::string &address)
{
    Json::Value body;
    body["address"] = address;
    body["visible"] = true;
    return body;
}

int64_t spare(const Json::Value &resource, const char *limit, const char *used)
{
    const auto left = numberOf(resource[limit]) - numberOf(resource[used]);
    return left > 0 ? left : 0;
}
}

drogon::Task<Json::Value> TronChain::balances(Network network, std::string address)
{
    const auto &host = network.hosts.front();
    const auto account = co_await http_.getJson(host, "/v1/accounts/" + address);
    const auto &data = account["data"];
    if (!data.isArray())
        throw ChainUnavailable();
    Json::Value reply;
    reply["coins"][network.native] = data.empty() ? "0" : numberText(data[0]["balance"]);
    reply["tokens"] = Json::Value(Json::arrayValue);
    for (const auto &coin : coinsOf(network.chainId))
    {
        if (coin.contract.empty())
            continue;
        const auto result = co_await http_.postJson(
            host, "/wallet/triggerconstantcontract", constantCall(address, coin.contract, "balanceOf(address)", tronWord(address)));
        const auto word = result["constant_result"].isArray() && !result["constant_result"].empty()
                              ? result["constant_result"][0].asString()
                              : std::string();
        if (word.size() < 64)
            throw ChainUnavailable();
        reply["coins"][coin.symbol] = wordToText(word);
    }
    if (data.empty())
        co_return reply;
    for (const auto &entry : data[0]["trc20"])
    {
        for (const auto &contract : entry.getMemberNames())
        {
            const auto *coin = coinByContract(network.chainId, contract);
            if (coin)
                reply["coins"][coin->symbol] = numberText(entry[contract]);
            else
                reply["tokens"].append(otherToken(contract, numberText(entry[contract])));
        }
    }
    co_return reply;
}

drogon::Task<Json::Value> TronChain::quote(Network network, OtherOrder order)
{
    const auto host = network.hosts.front();
    const auto block = co_await http_.postJson(host, "/wallet/getnowblock", Json::Value(Json::objectValue));
    const auto parameters = co_await http_.postJson(host, "/wallet/getchainparameters", Json::Value(Json::objectValue));
    const auto resource = co_await http_.postJson(host, "/wallet/getaccountresource", addressBody(order.from));
    const auto recipient = co_await http_.postJson(host, "/wallet/getaccount", addressBody(order.recipient));
    const auto &raw = block["block_header"]["raw_data"];
    if (!raw.isObject())
        throw ChainUnavailable();

    std::map<std::string, int64_t> prices;
    for (const auto &item : parameters["chainParameter"])
        prices[item["key"].asString()] = numberOf(item["value"]);

    Json::Value reply;
    reply["block"]["timestamp"] = numberText(raw["timestamp"]);
    reply["block"]["txTrieRoot"] = raw["txTrieRoot"].asString();
    reply["block"]["parentHash"] = raw["parentHash"].asString();
    reply["block"]["number"] = numberText(raw["number"]);
    reply["block"]["witnessAddress"] = raw["witness_address"].asString();
    reply["block"]["version"] = raw["version"].asInt();
    reply["bandwidthPrice"] = static_cast<Json::Int64>(prices["getTransactionFee"]);
    reply["energyPrice"] = static_cast<Json::Int64>(prices["getEnergyFee"]);
    reply["bandwidth"] = static_cast<Json::Int64>(std::max(spare(resource, "freeNetLimit", "freeNetUsed"), spare(resource, "NetLimit", "NetUsed")));
    reply["spareEnergy"] = static_cast<Json::Int64>(spare(resource, "EnergyLimit", "EnergyUsed"));
    reply["newAccountFee"] = static_cast<Json::Int64>(
        recipient.empty() ? prices["getCreateNewAccountFeeInSystemContract"] + prices["getCreateAccountFee"] : 0);
    reply["energy"] = 0;
    if (order.coin.contract.empty())
        co_return reply;

    const auto result = co_await http_.postJson(
        host,
        "/wallet/triggerconstantcontract",
        constantCall(order.from, order.coin.contract, "transfer(address,uint256)", tronWord(order.recipient) + hexWord(order.amount)));
    const auto &ret = result["transaction"]["ret"];
    if (!result["result"]["result"].asBool() || (ret.isArray() && !ret.empty() && ret[0]["ret"].asString() == "FAILED"))
        throw ApiError(drogon::k409Conflict, "transfer_rejected", "Not enough " + order.coin.symbol + " for this transfer");
    reply["energy"] = static_cast<Json::Int64>(numberOf(result["energy_used"]));
    co_return reply;
}

drogon::Task<> TronChain::send(Network network, std::string raw)
{
    const auto reply = co_await http_.post(network.hosts.front(), "/wallet/broadcasttransaction", raw);
    if (reply.status != 200 || !reply.json.isObject())
        throw ChainUnavailable();
    if (reply.json["result"].asBool() || reply.json["code"].asString() == "DUP_TRANSACTION_ERROR")
        co_return;
    throw TransferRejected(reply.json["code"].asString());
}

drogon::Task<OtherStatus> TronChain::status(Network network, std::string hash, int64_t ageMs)
{
    Json::Value body;
    body["value"] = hash;
    const auto info = co_await http_.postJson(network.hosts.front(), "/wallet/gettransactioninfobyid", body);
    if (info.isMember("blockNumber"))
        co_return OtherStatus{info["result"].asString() == "FAILED" ? "failed" : "done", ""};
    co_return OtherStatus{ageMs > kGoneAfterMs ? "failed" : "pending", ""};
}

drogon::Task<std::vector<Movement>> TronChain::recent(Network network, std::string address)
{
    const auto host = network.hosts.front();
    std::vector<Movement> found;
    const auto tokens = co_await http_.getJson(host, "/v1/accounts/" + address + "/transactions/trc20?limit=30&only_confirmed=true");
    for (const auto &item : tokens["data"])
    {
        const auto *coin = coinByContract(network.chainId, item["token_info"]["address"].asString());
        const bool incoming = item["to"].asString() == address;
        if (!coin || item["type"].asString() != "Transfer" || numberText(item["value"]) == "0")
            continue;
        found.push_back(otherMovement(network,
                                      incoming,
                                      item["transaction_id"].asString(),
                                      0,
                                      coin->symbol,
                                      item[incoming ? "from" : "to"].asString(),
                                      numberText(item["value"]),
                                      numberOf(item["block_timestamp"])));
    }
    const auto plain = co_await http_.getJson(host, "/v1/accounts/" + address + "/transactions?limit=30&only_confirmed=true");
    for (const auto &item : plain["data"])
    {
        const auto &contract = item["raw_data"]["contract"][0];
        if (contract["type"].asString() != "TransferContract" || item["ret"][0]["contractRet"].asString() != "SUCCESS")
            continue;
        const auto &value = contract["parameter"]["value"];
        const auto owner = tronFromHex(value["owner_address"].asString());
        const auto receiver = tronFromHex(value["to_address"].asString());
        if (owner.empty() || receiver.empty())
            continue;
        const bool incoming = receiver == address;
        found.push_back(otherMovement(network,
                                      incoming,
                                      item["txID"].asString(),
                                      0,
                                      network.native,
                                      incoming ? owner : receiver,
                                      numberText(value["amount"]),
                                      numberOf(item["block_timestamp"])));
    }
    co_return found;
}
}
