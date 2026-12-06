#pragma once

#include <cstdint>
#include <string>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
struct IndexReply
{
    Json::Value records;
    std::string nextToken;
};

bool historyIndexReady();
std::string historyIndexChain(const Network &network);
int64_t historyIndexStart(const Network &network);
std::string checksumAddress(const std::string &address);
drogon::Task<IndexReply> historyIndexPage(const Network &network, std::string address, int64_t fromMs, int64_t toMs,
                                          std::string nextToken, int limit);
}
