#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <json/value.h>

namespace features::buysell::wallet
{
struct Network
{
    int chainId;
    std::string name;
    bool testnet;
    std::string native;
    std::vector<std::string> hosts;
    int64_t behindHead;
    std::string kind = "evm";
    bool extra = false;
    std::string priceId;
    Json::Value more;
};

struct Coin
{
    int chainId;
    std::string symbol;
    std::string contract;
    int decimals;
};

void loadNetworks();
void loadCoins();
const std::vector<Network> &networks();
const Network *findNetwork(int chainId);
const Network &homeNetwork();
std::string homePriceFeed();
std::vector<std::string> chainHosts(const Network &network);
std::string chainIdList();
std::vector<Coin> coinsOf(int chainId);
const Coin *findCoin(int chainId, const std::string &symbol);
const Coin *coinByContract(int chainId, const std::string &contract);
Json::Value toJson(const Network &network);
bool isGasless(const Network &network);
bool isAddress(const std::string &value);
std::string lowerText(std::string text);
}
