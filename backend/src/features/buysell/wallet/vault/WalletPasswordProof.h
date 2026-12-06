#pragma once
#include <cstdint>
#include <string>
#include <json/value.h>

namespace features::buysell::wallet
{
bool validPasswordProof(int64_t walletId, const std::string &address, const Json::Value &body);
}
