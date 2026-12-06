#include "features/buysell/wallet/chain/Network.h"

#include <algorithm>
#include <cctype>
#include <fstream>
#include <stdexcept>

#include <json/reader.h>

#include "core/config/Settings.h"
#include "features/buysell/wallet/chain/ListedTokens.h"

namespace features::buysell::wallet
{
namespace
{
const std::vector<Network> kMainnets = {
    {56, "BNB Smart Chain", false, "BNB", {"https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org"}, 3},
    {1, "Ethereum", false, "ETH", {"https://ethereum-rpc.publicnode.com", "https://rpc.mevblocker.io"}, 3},
    {137, "Polygon", false, "POL", {"https://polygon-bor-rpc.publicnode.com", "https://polygon.gateway.tenderly.co"}, 16},
    {42161, "Arbitrum One", false, "ETH", {"https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com"}, 5},
    {8453, "Base", false, "ETH", {"https://base-rpc.publicnode.com", "https://mainnet.base.org"}, 5},
    {10, "Optimism", false, "ETH", {"https://optimism-rpc.publicnode.com", "https://mainnet.optimism.io"}, 5},
    {43114, "Avalanche", false, "AVAX", {"https://avalanche-c-chain-rpc.publicnode.com"}, 3},
    {1000000000, "Bitcoin", false, "BTC", {"https://mempool.space/api", "https://blockstream.info/api"}, 0, "utxo"},
    {1000001950, "Tron", false, "TRX", {"https://api.trongrid.io", "https://tron-rpc.publicnode.com"}, 0, "tron"},
    {1000005010, "Solana", false, "SOL", {"https://api.mainnet-beta.solana.com"}, 0, "solana"},
    {1000006070, "TON", false, "TON", {"https://toncenter.com/api/v3"}, 0, "ton"},
    {1000001440, "XRP Ledger", false, "XRP", {"https://xrplcluster.com", "https://s1.ripple.com:51234"}, 0, "ripple"},
    {1000000020, "Litecoin", false, "LTC", {"https://litecoinspace.org/api"}, 0, "utxo"},
    {1000000030, "Dogecoin", false, "DOGE", {"https://blockbook.doge.zelcore.io/api/v2"}, 0, "utxo"}};

const std::vector<Network> kTestnets = {
    {97, "BNB Smart Chain Testnet", true, "BNB", {"https://bsc-testnet-rpc.publicnode.com", "https://data-seed-prebsc-1-s1.bnbchain.org:8545"}, 3},
    {11155111, "Ethereum Sepolia", true, "ETH", {"https://ethereum-sepolia-rpc.publicnode.com"}, 3},
    {80002, "Polygon Amoy", true, "POL", {"https://polygon-amoy-bor-rpc.publicnode.com"}, 16},
    {421614, "Arbitrum Sepolia", true, "ETH", {"https://arbitrum-sepolia-rpc.publicnode.com"}, 5},
    {84532, "Base Sepolia", true, "ETH", {"https://base-sepolia-rpc.publicnode.com", "https://sepolia.base.org"}, 5},
    {11155420, "Optimism Sepolia", true, "ETH", {"https://optimism-sepolia-rpc.publicnode.com", "https://sepolia.optimism.io"}, 5},
    {43113, "Avalanche Fuji", true, "AVAX", {"https://avalanche-fuji-c-chain-rpc.publicnode.com"}, 3},
    {1000000001, "Bitcoin Signet", true, "BTC", {"https://mempool.space/signet/api"}, 0, "utxo"},
    {1000001951, "Tron Nile", true, "TRX", {"https://nile.trongrid.io"}, 0, "tron"},
    {1000005011, "Solana Devnet", true, "SOL", {"https://api.devnet.solana.com"}, 0, "solana"},
    {1000006071, "TON Testnet", true, "TON", {"https://testnet.toncenter.com/api/v3"}, 0, "ton"},
    {1000001441, "XRP Testnet", true, "XRP", {"https://s.altnet.rippletest.net:51234"}, 0, "ripple"},
    {1000000021, "Litecoin Testnet", true, "LTC", {"https://litecoinspace.org/testnet/api"}, 0, "utxo"}};

constexpr auto kCoinsFile = "config/coins.json";
constexpr auto kNetworksFile = "config/networks.json";
constexpr int64_t kExtraBehind = 6;

std::vector<Network> allNetworks;

std::vector<Coin> allCoins;

std::string contractText(const std::string &contract)
{
    return contract.rfind("0x", 0) == 0 ? lowerText(contract) : contract;
}
}

std::string lowerText(std::string text)
{
    std::transform(text.begin(), text.end(), text.begin(), [](unsigned char c) { return std::tolower(c); });
    return text;
}

void loadNetworks()
{
    const bool testnet = core::config::settings().walletNetwork != "mainnet";
    allNetworks = testnet ? kTestnets : kMainnets;
    std::ifstream file(kNetworksFile);
    Json::Value list;
    Json::CharReaderBuilder builder;
    std::string errors;
    if (!file || !Json::parseFromStream(builder, file, &list, &errors) || !list.isArray())
        throw std::runtime_error(std::string("Cannot read ") + kNetworksFile);
    for (const auto &item : list)
    {
        if (item["testnet"].asBool() != testnet)
            continue;
        Network network{item["chainId"].asInt(), item["name"].asString(), testnet, item["native"].asString(), {}, kExtraBehind};
        for (const auto &host : item["hosts"])
            network.hosts.push_back(host.asString());
        network.kind = item["kind"].asString();
        network.extra = true;
        network.priceId = item["price"].asString();
        network.more = item;
        allNetworks.push_back(network);
    }
    const auto &wanted = core::config::settings().walletChains;
    if (wanted.empty())
        return;
    std::erase_if(allNetworks, [&](const Network &network) { return std::find(wanted.begin(), wanted.end(), network.chainId) == wanted.end(); });
    if (allNetworks.size() != wanted.size())
        throw std::runtime_error("wallet_chains lists a network that does not exist");
}

void loadCoins()
{
    std::ifstream file(kCoinsFile);
    Json::Value list;
    Json::CharReaderBuilder builder;
    std::string errors;
    if (!file || !Json::parseFromStream(builder, file, &list, &errors) || !list.isArray())
        throw std::runtime_error(std::string("Cannot read ") + kCoinsFile);
    for (const auto &item : list)
        allCoins.push_back(Coin{item["chainId"].asInt(),
                                item["symbol"].asString(),
                                contractText(item["contract"].asString()),
                                item["decimals"].asInt()});
    if (!findCoin(homeNetwork().chainId, "USDT"))
        throw std::runtime_error("coins.json must list USDT on the home network");
}

const std::vector<Network> &networks()
{
    return allNetworks;
}

const Network *findNetwork(int chainId)
{
    for (const auto &network : networks())
    {
        if (network.chainId == chainId)
            return &network;
    }
    return nullptr;
}

const Network &homeNetwork()
{
    return networks().front();
}

std::string homePriceFeed()
{
    return homeNetwork().testnet ? "0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526" : "0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE";
}

std::vector<std::string> chainHosts(const Network &network)
{
    const auto &own = core::config::settings().walletRpc;
    if (!own.empty() && network.chainId == homeNetwork().chainId)
        return {own};
    return network.hosts;
}

std::string chainIdList()
{
    std::string text;
    for (const auto &network : networks())
        text += (text.empty() ? "{" : ",") + std::to_string(network.chainId);
    return text + "}";
}

std::vector<Coin> coinsOf(int chainId)
{
    std::vector<Coin> found;
    for (const auto &coin : allCoins)
    {
        if (coin.chainId == chainId)
            found.push_back(coin);
    }
    return found;
}

const Coin *findCoin(int chainId, const std::string &symbol)
{
    if (symbol.find('~') != std::string::npos)
    {
        const auto *token = listedById(symbol);
        return token && token->coin.chainId == chainId ? &token->coin : nullptr;
    }
    for (const auto &coin : allCoins)
    {
        if (coin.chainId == chainId && coin.symbol == symbol)
            return &coin;
    }
    return nullptr;
}

const Coin *coinByContract(int chainId, const std::string &contract)
{
    const auto wanted = contractText(contract);
    for (const auto &coin : allCoins)
    {
        if (coin.chainId == chainId && !coin.contract.empty() && coin.contract == wanted)
            return &coin;
    }
    const auto *token = listedToken(chainId, contract);
    return token ? &token->coin : nullptr;
}

Json::Value toJson(const Network &network)
{
    Json::Value json;
    json["chainId"] = network.chainId;
    json["name"] = network.name;
    json["testnet"] = network.testnet;
    json["native"] = network.native;
    json["kind"] = network.kind;
    json["extra"] = network.extra;
    json["gasless"] = isGasless(network);
    return json;
}

bool isGasless(const Network &network)
{
    return core::config::settings().walletGasless && network.chainId == homeNetwork().chainId && (network.chainId == 56 || network.chainId == 97);
}

bool isAddress(const std::string &value)
{
    return value.size() == 42 && value[0] == '0' && value[1] == 'x' &&
           value.find_first_not_of("0123456789abcdefABCDEF", 2) == std::string::npos;
}
}
