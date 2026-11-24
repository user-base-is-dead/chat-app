#pragma once

#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

namespace features::buysell::wallet
{
class PriceService
{
  public:
    drogon::Task<Json::Value> live();
    drogon::Task<Json::Value> tokens(std::vector<std::string> ids);
    drogon::Task<Json::Value> history(std::string asset, std::string range);
};
}
