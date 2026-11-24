#pragma once

#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/activity/TokenRepository.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/vault/WalletRepository.h"

namespace features::buysell::wallet
{
struct Target
{
    std::string contract;
    std::string selector;
};

class ChainService
{
  public:
    drogon::Task<Json::Value> balances(int chainId, Wallet wallet);
    drogon::Task<> removeToken(int chainId, Wallet wallet, std::string contract);
    drogon::Task<> addToken(int chainId, Wallet wallet, std::string contract);
    drogon::Task<Json::Value> quote(int chainId, Wallet wallet, std::string asset, std::string recipient, std::string amount);

  private:
    drogon::Task<std::vector<std::string>> askMany(Network network, std::vector<Target> targets, std::string address);
    drogon::Task<> findListed(Network network, Wallet wallet);
    drogon::Task<> searchListed(Network network, Wallet wallet);
    drogon::Task<Json::Value> evmTokens(Network network, Wallet wallet);
    drogon::Task<Json::Value> otherBalances(Network network, Wallet wallet, std::string address);
    drogon::Task<Json::Value> otherQuote(Network network, std::string address, std::string asset, std::string recipient, std::string amount);

    ChainClient chain_;
    TokenRepository tokens_;
};
}
