#pragma once

#include <cstdint>
#include <string>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

namespace features::buysell::wallet
{
class ContactRepository
{
  public:
    drogon::Task<Json::Value> list(int64_t userId);
    drogon::Task<bool> add(int64_t userId, std::string name, std::string kind, int chainId, std::string address, std::string memo);
    drogon::Task<> remove(int64_t userId, int64_t contactId);
};
}
