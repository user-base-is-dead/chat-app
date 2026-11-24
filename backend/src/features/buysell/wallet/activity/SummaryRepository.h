#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>

#include "features/buysell/wallet/activity/HistoryFilter.h"

namespace features::buysell::wallet
{
struct SummaryRow
{
    std::string month;
    int chainId;
    std::string asset;
    std::string feeAsset;
    std::string received;
    std::string sent;
    std::string fees;
};

struct Summary
{
    std::vector<SummaryRow> rows;
    int64_t firstAt;
};

class SummaryRepository
{
  public:
    drogon::Task<Summary> summary(int64_t walletId, HistoryFilter filter, std::string timezone);
};
}
