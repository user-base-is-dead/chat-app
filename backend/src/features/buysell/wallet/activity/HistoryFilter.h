#pragma once

#include <cstdint>
#include <string>

namespace features::buysell::wallet
{
struct HistoryFilter
{
    int64_t from = 0;
    int64_t to = 0;
    std::string direction;
    std::string asset;
    int chainId = 0;
    int64_t beforeAt = 0;
    int64_t beforeId = 0;
    bool swapsOnly = false;
    bool reportFees = false;
};
}
