#pragma once

#include <string>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/others/ChainHttp.h"
#include "features/buysell/wallet/vault/WalletRepository.h"

namespace features::buysell::wallet
{
class SwapService
{
  public:
    drogon::Task<Json::Value> quote(Wallet wallet, Json::Value body);
    drogon::Task<Json::Value> build(Wallet wallet, Json::Value body);
    drogon::Task<Json::Value> prepare(Wallet wallet, Json::Value body);

  private:
    ChainHttp http_;
    ChainClient chain_;
};

Json::Value swapNetworks();
}
