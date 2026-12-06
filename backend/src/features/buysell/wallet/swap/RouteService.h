#pragma once

#include <string>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/activity/TransferRepository.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/others/ChainHttp.h"
#include "features/buysell/wallet/swap/BridgeService.h"
#include "features/buysell/wallet/vault/WalletRepository.h"

namespace features::buysell::wallet
{
bool canRoute(const std::string &route, int fromChainId, const std::string &from, int toChainId, const std::string &to);
Json::Value routeCoins();

class RouteService
{
  public:
    drogon::Task<Json::Value> lifi(Wallet wallet, Json::Value body);
    drogon::Task<Json::Value> thor(Wallet wallet, Json::Value body);
    drogon::Task<BridgeProgress> progress(Transfer transfer);

  private:
    drogon::Task<BridgeProgress> lifiProgress(Transfer transfer);
    drogon::Task<BridgeProgress> thorProgress(Transfer transfer);
    drogon::Task<std::string> vault();

    ChainClient chain_;
    ChainHttp http_;
};
}
