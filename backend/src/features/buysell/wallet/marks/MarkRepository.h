#pragma once

#include <cstdint>
#include <string>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

namespace features::buysell::wallet
{
class MarkRepository
{
  public:
    drogon::Task<Json::Value> list(int64_t walletId);
    drogon::Task<> set(int64_t walletId, std::string asset, std::string mark);
};
}
