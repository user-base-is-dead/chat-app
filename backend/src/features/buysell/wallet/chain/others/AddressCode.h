#pragma once

#include <string>

namespace features::buysell::wallet
{
std::string base58Bytes(const std::string &text, const std::string &alphabet);
std::string base58Text(const std::string &bytes);
bool isTronAddress(const std::string &value);
std::string tronWord(const std::string &address);
std::string tronFromHex(const std::string &hex);
bool isRippleAddress(const std::string &value);
bool isSolanaAddress(const std::string &value);
std::string tonRaw(const std::string &value);
bool isCoinAddress(int chainId, const std::string &value);
}
