#pragma once

#include <string>

namespace core::config
{
struct Settings
{
    std::string jwtSecret;
    int nodeId = 1;
    std::string fcmKeyFile;
    std::string walletNetwork;
    std::string walletRpc;
    std::string relayerUrl;
    std::string relayerAccessFile;
};

void load();
const Settings &settings();
}
