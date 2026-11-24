#pragma once

#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/activity/MovementRepository.h"
#include "features/buysell/wallet/activity/SummaryRepository.h"
#include "features/buysell/wallet/activity/TransferRepository.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/fees/RelayerClient.h"
#include "features/buysell/wallet/vault/WalletRepository.h"

namespace features::buysell::wallet
{
Json::Value toJson(const Transfer &transfer);

class TransferService
{
  public:
    drogon::Task<Transfer> send(Wallet wallet, Json::Value body);
    drogon::Task<Json::Value> activity(Wallet wallet, HistoryFilter filter);
    drogon::Task<Json::Value> one(Wallet wallet, std::string hash);
    drogon::Task<Json::Value> summary(Wallet wallet, HistoryFilter filter, std::string timezone);

  private:
    drogon::Task<> update(Wallet wallet, std::vector<Transfer> *transfers);
    drogon::Task<> repeat(Network network, std::string raw);
    drogon::Task<std::string> refusal(Network network, std::string hash, std::string error);
    drogon::Task<> broadcast(Network network, Transfer transfer, std::string raw);
    drogon::Task<> settleOther(Network network, std::vector<Transfer> *transfers);
    drogon::Task<> settle(Wallet wallet, Network network, std::vector<Transfer> *transfers);
    drogon::Task<> findHashes(std::vector<Transfer> *transfers);

    TransferRepository transfers_;
    MovementRepository movements_;
    SummaryRepository summaries_;
    ChainClient chain_;
    RelayerClient relayer_;
};
}
