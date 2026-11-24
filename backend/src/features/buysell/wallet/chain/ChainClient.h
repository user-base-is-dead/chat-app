#pragma once

#include <stdexcept>
#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
struct ChainCall
{
    std::string method;
    Json::Value params;
};

struct ChainResult
{
    Json::Value value;
    std::string error;
};

class ChainUnavailable : public std::runtime_error
{
  public:
    ChainUnavailable();
};

class ChainClient
{
  public:
    drogon::Task<std::vector<ChainResult>> callAll(Network network, std::vector<ChainCall> calls);
    drogon::Task<ChainResult> call(Network network, ChainCall call);
};
}
