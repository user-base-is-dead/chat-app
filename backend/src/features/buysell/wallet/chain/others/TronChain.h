#pragma once

#include "features/buysell/wallet/chain/others/OtherChain.h"

namespace features::buysell::wallet
{
struct TronHistoryPage
{
    std::vector<Movement> movements;
    std::string next;
};

class TronChain : public OtherChain
{
  public:
    drogon::Task<Json::Value> balances(Network network, std::string address) override;
    drogon::Task<Json::Value> quote(Network network, OtherOrder order) override;
    drogon::Task<> send(Network network, std::string raw) override;
    drogon::Task<OtherStatus> status(Network network, std::string hash, int64_t ageMs) override;
    drogon::Task<std::vector<Movement>> recent(Network network, std::string address) override;
    drogon::Task<TronHistoryPage> historyPage(Network network, std::string address, bool tokens, std::string cursor);
};
}
