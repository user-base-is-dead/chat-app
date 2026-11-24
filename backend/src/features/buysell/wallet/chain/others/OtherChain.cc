#include "features/buysell/wallet/chain/others/OtherChain.h"

#include <chrono>
#include <cstdio>

#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/others/AlgorandChain.h"
#include "features/buysell/wallet/chain/others/AptosChain.h"
#include "features/buysell/wallet/chain/others/CosmosChain.h"
#include "features/buysell/wallet/chain/others/NearChain.h"
#include "features/buysell/wallet/chain/others/RippleChain.h"
#include "features/buysell/wallet/chain/others/SolanaChain.h"
#include "features/buysell/wallet/chain/others/StellarChain.h"
#include "features/buysell/wallet/chain/others/SuiChain.h"
#include "features/buysell/wallet/chain/others/TonChain.h"
#include "features/buysell/wallet/chain/others/TronChain.h"
#include "features/buysell/wallet/chain/others/UtxoChain.h"

namespace features::buysell::wallet
{
OtherChain *otherChain(const std::string &kind)
{
    static TronChain tron;
    static UtxoChain utxo;
    static SolanaChain solana;
    static TonChain ton;
    static RippleChain ripple;
    static CosmosChain cosmos;
    static StellarChain stellar;
    static AptosChain aptos;
    static SuiChain sui;
    static NearChain near;
    static AlgorandChain algorand;
    if (kind == "tron")
        return &tron;
    if (kind == "utxo")
        return &utxo;
    if (kind == "solana")
        return &solana;
    if (kind == "ton")
        return &ton;
    if (kind == "ripple")
        return &ripple;
    if (kind == "cosmos")
        return &cosmos;
    if (kind == "stellar")
        return &stellar;
    if (kind == "aptos")
        return &aptos;
    if (kind == "sui")
        return &sui;
    if (kind == "near")
        return &near;
    if (kind == "algorand")
        return &algorand;
    return nullptr;
}

Movement otherMovement(const Network &network,
                       bool incoming,
                       const std::string &hash,
                       int64_t index,
                       const std::string &asset,
                       const std::string &peer,
                       const std::string &amount,
                       int64_t at)
{
    return Movement{0, network.chainId, incoming ? "in" : "out", hash, index, asset, peer, amount, at > 0 ? at : nowMs()};
}

int64_t isoTime(const std::string &text)
{
    int year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0;
    if (std::sscanf(text.c_str(), "%d-%d-%dT%d:%d:%d", &year, &month, &day, &hour, &minute, &second) != 6)
        return 0;
    const std::chrono::sys_days days = std::chrono::year(year) / month / day;
    const auto time = days + std::chrono::hours(hour) + std::chrono::minutes(minute) + std::chrono::seconds(second);
    return std::chrono::duration_cast<std::chrono::milliseconds>(time.time_since_epoch()).count();
}

std::string decimalUnits(const std::string &text, int decimals)
{
    const auto dot = text.find('.');
    auto digits = dot == std::string::npos ? text : text.substr(0, dot);
    auto part = dot == std::string::npos ? std::string() : text.substr(dot + 1);
    part.resize(static_cast<size_t>(decimals), '0');
    digits += part;
    const auto start = digits.find_first_not_of('0');
    const auto clean = start == std::string::npos ? std::string("0") : digits.substr(start);
    return isAmount(clean) ? clean : "0";
}

Json::Value otherToken(const std::string &contract, const std::string &amount)
{
    Json::Value token;
    token["contract"] = contract;
    token["amount"] = amount;
    return token;
}
}
