#include "features/buysell/wallet/chain/ListedTokens.h"

#include <algorithm>
#include <cctype>
#include <fstream>
#include <map>
#include <stdexcept>
#include <unordered_map>

#include <json/reader.h>

#include "features/buysell/wallet/chain/others/AddressCode.h"

namespace features::buysell::wallet
{
namespace
{
constexpr auto kFile = "config/listedTokens.json";
constexpr size_t kMaxSymbol = 12;

std::map<int, std::unordered_map<std::string, ListedToken>> listed;

std::string keyOf(int chainId, const std::string &contract)
{
    if (contract.rfind("0x", 0) == 0)
        return lowerText(contract);
    const auto *network = findNetwork(chainId);
    return network && network->kind == "ton" ? tonRaw(contract) : contract;
}
}

void loadListedTokens()
{
    std::ifstream file(kFile);
    Json::Value all;
    Json::CharReaderBuilder builder;
    std::string errors;
    if (!file || !Json::parseFromStream(builder, file, &all, &errors) || !all.isObject())
        throw std::runtime_error(std::string("Cannot read ") + kFile);
    for (const auto &chain : all.getMemberNames())
    {
        const auto chainId = std::stoi(chain);
        if (!findNetwork(chainId))
            continue;
        auto &table = listed[chainId];
        for (const auto &folder : all[chain].getMemberNames())
        {
            if (coinByContract(chainId, folder))
                continue;
            const auto &item = all[chain][folder];
            const auto contract = folder.rfind("0x", 0) == 0 ? lowerText(folder) : folder;
            table[keyOf(chainId, folder)] = ListedToken{
                Coin{chainId, chain + "~" + contract, contract, item[1].asInt()}, item[0].asString(), item[2].asString(), folder};
        }
    }
}

const ListedToken *listedToken(int chainId, const std::string &contract)
{
    const auto table = listed.find(chainId);
    if (table == listed.end() || contract.empty())
        return nullptr;
    const auto it = table->second.find(keyOf(chainId, contract));
    return it == table->second.end() ? nullptr : &it->second;
}

const ListedToken *listedById(const std::string &id)
{
    const auto split = id.find('~');
    if (split == std::string::npos || split == 0 || split > 10 || id.find_first_not_of("0123456789") != split)
        return nullptr;
    return listedToken(static_cast<int>(std::stoll(id.substr(0, split))), id.substr(split + 1));
}

std::vector<std::string> listedContracts(int chainId)
{
    std::vector<std::string> contracts;
    const auto table = listed.find(chainId);
    if (table == listed.end())
        return contracts;
    for (const auto &[key, token] : table->second)
    {
        if (isAddress(token.coin.contract))
            contracts.push_back(token.coin.contract);
    }
    return contracts;
}

std::vector<const ListedToken *> searchTokens(const std::string &text, size_t limit)
{
    const auto wanted = lowerText(text);
    std::vector<std::pair<int, const ListedToken *>> found;
    for (const auto &[chainId, table] : listed)
    {
        for (const auto &[key, token] : table)
        {
            const auto symbol = lowerText(token.symbol);
            const auto name = lowerText(token.name);
            const int rank = symbol == wanted || lowerText(token.coin.contract) == wanted ? 0
                             : symbol.rfind(wanted, 0) == 0                             ? 1
                             : name.rfind(wanted, 0) == 0                               ? 2
                             : name.find(wanted) != std::string::npos                   ? 3
                                                                                        : 4;
            if (rank < 4)
                found.emplace_back(rank, &token);
        }
    }
    std::sort(found.begin(), found.end(), [](const auto &a, const auto &b) {
        return a.first != b.first ? a.first < b.first
               : a.second->symbol.size() != b.second->symbol.size() ? a.second->symbol.size() < b.second->symbol.size()
                                                                     : a.second->coin.symbol < b.second->coin.symbol;
    });
    std::vector<const ListedToken *> tokens;
    for (size_t i = 0; i < std::min(found.size(), limit); ++i)
        tokens.push_back(found[i].second);
    return tokens;
}

Json::Value toJson(const ListedToken &token)
{
    Json::Value json;
    json["id"] = token.coin.symbol;
    json["chainId"] = token.coin.chainId;
    json["symbol"] = token.symbol;
    json["name"] = token.name;
    json["contract"] = token.coin.contract;
    json["decimals"] = token.coin.decimals;
    return json;
}

std::string plainSymbol(const std::string &text)
{
    if (text.empty() || text.size() > kMaxSymbol)
        return "";
    for (const unsigned char letter : text)
    {
        if (!std::isalnum(letter) && letter != '$' && letter != '+')
            return "";
    }
    return text;
}
}
