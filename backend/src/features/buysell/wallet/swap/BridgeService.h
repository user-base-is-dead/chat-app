#pragma once

#include <string>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/activity/TransferRepository.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/others/ChainHttp.h"
#include "features/buysell/wallet/vault/WalletRepository.h"

namespace features::buysell::wallet
{
struct BridgeProgress
{
    std::string status;
    std::string hash;
};

class BridgeService
{
  public:
    drogon::Task<Json::Value> quote(Wallet wallet, Json::Value body);
    drogon::Task<BridgeProgress> progress(Transfer transfer);

  private:
    ChainHttp http_;
    ChainClient chain_;
};

Json::Value bridgeNetworks();
bool canBridge(int fromChainId, int toChainId);
}
