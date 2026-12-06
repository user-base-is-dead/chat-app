#pragma once

#include <cstdint>
#include <string>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/vault/WalletRepository.h"

namespace features::buysell::wallet
{
Json::Value toJson(const Wallet &wallet);

class WalletService
{
  public:
    drogon::Task<Json::Value> overview(int64_t userId);
    drogon::Task<> addKeyring(int64_t userId, Json::Value body);
    drogon::Task<Wallet> create(int64_t userId, Json::Value body);
    drogon::Task<Wallet> require(int64_t walletId, int64_t userId);
    drogon::Task<Wallet> addAddresses(int64_t walletId, int64_t userId, Json::Value body);
    drogon::Task<std::string> lockedPhrase(int64_t walletId, int64_t userId);
    drogon::Task<Json::Value> protection(int64_t walletId, int64_t userId);
    drogon::Task<Wallet> update(int64_t walletId, int64_t userId, Json::Value body);
    drogon::Task<Wallet> setDeleted(int64_t walletId, int64_t userId, bool deleted);

  private:
    WalletRepository wallets_;
};
}
