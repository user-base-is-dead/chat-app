#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>

namespace features::buysell::wallet
{
class TokenRepository
{
  public:
    drogon::Task<> add(int64_t walletId, int chainId, std::string contract);
    drogon::Task<> remove(int64_t walletId, int chainId, std::string contract);
    drogon::Task<std::vector<std::string>> held(int chainId);
    drogon::Task<std::vector<std::string>> list(int64_t walletId, int chainId);
};
}
