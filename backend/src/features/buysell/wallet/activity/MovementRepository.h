#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>

#include "features/buysell/wallet/activity/HistoryFilter.h"

namespace features::buysell::wallet
{
struct Movement
{
    int64_t id;
    int chainId;
    std::string direction;
    std::string hash;
    int64_t logIndex;
    std::string asset;
    std::string peer;
    std::string amount;
    int64_t createdAt;
};

struct Change
{
    int64_t at;
    int chainId;
    std::string asset;
    std::string amount;
};

class MovementRepository
{
  public:
    drogon::Task<std::vector<std::string>> addresses();
    drogon::Task<std::optional<int64_t>> scannedBlock(int chainId);
    drogon::Task<> setScannedBlock(int chainId, int64_t block);
    drogon::Task<> add(std::string address, int chainId, Movement movement);
    drogon::Task<> addTo(int64_t walletId, Movement movement);
    drogon::Task<std::vector<Movement>> listOwn(int64_t walletId, HistoryFilter filter, int limit);
    drogon::Task<std::vector<Change>> lastDay(int64_t walletId);
};
}
