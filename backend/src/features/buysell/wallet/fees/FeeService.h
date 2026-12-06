#pragma once

#include <cstdint>
#include <string>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/activity/TransferRepository.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/fees/RelayerClient.h"
#include "features/buysell/wallet/vault/WalletRepository.h"

namespace features::buysell::wallet
{
class FeeService
{
  public:
    drogon::Task<Json::Value> quote(int64_t userId, Wallet wallet, std::string recipient, bool swap);
    drogon::Task<Transfer> send(int64_t userId, Wallet wallet, Json::Value body);
    drogon::Task<Transfer> swap(int64_t userId, Wallet wallet, Json::Value body);

  private:
    struct ChainState
    {
        unsigned __int128 cost;
        bool delegated;
        int64_t accountNonce;
        int64_t operationNonce;
    };

    drogon::Task<ChainState> chainState(std::string address, bool swap);
    drogon::Task<Transfer> relay(Wallet wallet, Transfer transfer, Json::Value order, int64_t operationNonce, bool swap);
    drogon::Task<bool> isOwnWallet(int64_t userId, std::string recipient);

    WalletRepository wallets_;
    TransferRepository transfers_;
    ChainClient chain_;
    RelayerClient relayer_;
};
}
