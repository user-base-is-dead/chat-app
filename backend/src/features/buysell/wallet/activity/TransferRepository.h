#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>

#include "features/buysell/wallet/activity/HistoryFilter.h"

namespace features::buysell::wallet
{
struct Transfer
{
    int64_t id;
    int chainId;
    std::string hash;
    std::string asset;
    std::string recipient;
    std::string amount;
    int64_t nonce;
    std::string status;
    int64_t createdAt;
    std::string opHash;
    std::string networkFee = "0";
    std::string serviceFee = "0";
    std::string feeAsset = "USDT";
    std::string memo;
    std::string type = "transfer";
    std::string toAsset;
    std::string toAmount = "0";
    int toChainId = 0;
    std::string toStatus;
    std::string toHash;
    bool feeExact = false;
    std::string route;
};

class TransferRepository
{
  public:
    drogon::Task<bool> add(int64_t walletId, Transfer transfer);
    drogon::Task<std::optional<Transfer>> find(int64_t walletId, std::string hash);
    drogon::Task<std::optional<Transfer>> findSent(int64_t walletId, std::string hash);
    drogon::Task<std::vector<Transfer>> open(int64_t walletId, int limit);
    drogon::Task<std::vector<Transfer>> list(int64_t walletId, HistoryFilter filter, int limit);
    drogon::Task<> setStatus(int64_t id, std::string status);
    drogon::Task<> setPaid(int64_t id, std::string networkFee, std::string serviceFee);
    drogon::Task<> setArrival(int64_t id, std::string status, std::string hash);
    drogon::Task<> setHash(int64_t id, std::string hash);
    drogon::Task<> reuse(int64_t id, Transfer transfer);
};
}
