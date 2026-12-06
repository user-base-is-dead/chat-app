#pragma once

#include <string>
#include <vector>

namespace core::config
{
struct Settings
{
    std::string jwtSecret;
    int nodeId = 1;
    std::string fcmKeyFile;
    std::string walletNetwork;
    std::vector<int> walletChains;
    bool walletGasless = true;
    bool walletLocalOnly = false;
    std::string walletRpc;
    std::string relayerUrl;
    std::string relayerAccessFile;
};

std::string configFile();
void load();
const Settings &settings();
}
