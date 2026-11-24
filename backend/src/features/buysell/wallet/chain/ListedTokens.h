#pragma once

#include <string>
#include <vector>

#include <json/value.h>

#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
struct ListedToken
{
    Coin coin;
    std::string symbol;
    std::string name;
    std::string folder;
};

void loadListedTokens();
const ListedToken *listedToken(int chainId, const std::string &contract);
const ListedToken *listedById(const std::string &id);
std::vector<std::string> listedContracts(int chainId);
std::vector<const ListedToken *> searchTokens(const std::string &text, size_t limit);
Json::Value toJson(const ListedToken &token);
std::string plainSymbol(const std::string &text);
}
