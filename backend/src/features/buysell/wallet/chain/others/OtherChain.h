#pragma once

#include <stdexcept>
#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/activity/MovementRepository.h"
#include "features/buysell/wallet/chain/Network.h"
#include "features/buysell/wallet/chain/others/ChainHttp.h"

namespace features::buysell::wallet
{
struct OtherOrder
{
    std::string from;
    Coin coin;
    std::string recipient;
    std::string amount;
};

class TransferRejected : public std::runtime_error
{
  public:
    using std::runtime_error::runtime_error;
};

struct OtherStatus
{
    std::string status;
    std::string hash;
};

class OtherChain
{
  public:
    virtual ~OtherChain() = default;
    virtual drogon::Task<Json::Value> balances(Network network, std::string address) = 0;
    virtual drogon::Task<Json::Value> quote(Network network, OtherOrder order) = 0;
    virtual drogon::Task<> send(Network network, std::string raw) = 0;
    virtual drogon::Task<OtherStatus> status(Network network, std::string hash, int64_t ageMs) = 0;
    virtual drogon::Task<std::vector<Movement>> recent(Network network, std::string address) = 0;

  protected:
    ChainHttp http_;
};

OtherChain *otherChain(const std::string &kind);
Movement otherMovement(const Network &network,
                       bool incoming,
                       const std::string &hash,
                       int64_t index,
                       const std::string &asset,
                       const std::string &peer,
                       const std::string &amount,
                       int64_t at);
int64_t isoTime(const std::string &text);
std::string decimalUnits(const std::string &text, int decimals);
Json::Value otherToken(const std::string &contract, const std::string &amount);
}
