#include "core/config/Settings.h"

#include <cstdlib>
#include <stdexcept>

#include <drogon/drogon.h>

namespace core::config
{
namespace
{
Settings current;
}

std::string configFile()
{
    const char *file = std::getenv("CIVENTH_CONFIG");
    return file ? file : "config/config.json";
}

void load()
{
    const auto &custom = drogon::app().getCustomConfig();

    const char *envSecret = std::getenv("CIVENTH_JWT_SECRET");
    current.jwtSecret = envSecret ? envSecret : custom["jwt_secret"].asString();
    if (current.jwtSecret.size() < 32)
        throw std::runtime_error("jwt_secret must be at least 32 characters");

    current.nodeId = custom.get("node_id", 1).asInt();
    if (current.nodeId < 0 || current.nodeId > 1023)
        throw std::runtime_error("node_id must be between 0 and 1023");

    const char *envFcm = std::getenv("CIVENTH_FCM_KEY");
    current.fcmKeyFile = envFcm ? envFcm : custom.get("fcm_key_file", "").asString();

    const char *envNetwork = std::getenv("CIVENTH_WALLET_NETWORK");
    current.walletNetwork = envNetwork ? envNetwork : custom.get("wallet_network", "testnet").asString();
    if (current.walletNetwork != "testnet" && current.walletNetwork != "mainnet")
        throw std::runtime_error("wallet_network must be testnet or mainnet");

    for (const auto &chain : custom["wallet_chains"])
        current.walletChains.push_back(chain.asInt());
    current.walletGasless = custom.get("wallet_gasless", true).asBool();
    current.walletLocalOnly = custom.get("wallet_local_only", false).asBool();

    const char *envRpc = std::getenv("CIVENTH_WALLET_RPC");
    current.walletRpc = envRpc ? envRpc : custom.get("wallet_rpc", "").asString();
    const char *envRelayer = std::getenv("CIVENTH_RELAYER_URL");
    current.relayerUrl = envRelayer ? envRelayer : custom.get("relayer_url", "http://127.0.0.1:8090").asString();
    const char *envAccess = std::getenv("CIVENTH_RELAYER_ACCESS");
    current.relayerAccessFile = envAccess ? envAccess : custom.get("relayer_access_file", "relayer/data/access.txt").asString();
}

const Settings &settings()
{
    return current;
}
}
