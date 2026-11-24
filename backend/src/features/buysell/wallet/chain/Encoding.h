#pragma once

#include <cstdint>
#include <optional>
#include <string>

#include <json/value.h>

#include "features/buysell/wallet/chain/ChainClient.h"

namespace features::buysell::wallet
{
inline const std::string kEntryPoint = "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108";
inline const std::string kAccountCode = "0xe6Cae83BdE06E4c305530e199D7217f42808555B";

bool isHexText(const std::string &value, size_t minSize, size_t maxSize);
bool isAmount(const std::string &value);
int64_t hexToInt(const Json::Value &value);
int64_t nowMs();
std::string paddedWord(const std::string &hex);
Json::Value oneParam(const std::string &value);
ChainCall operationNonceCall(const std::string &address);
ChainCall priceCall(const std::string &feed);
int64_t priceFrom(const ChainResult &result);
std::optional<unsigned __int128> hexToUnits(const std::string &hex);
std::string unitsToText(unsigned __int128 value);
}
