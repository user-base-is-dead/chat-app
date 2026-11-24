#include "features/buysell/wallet/activity/OtherSync.h"

#include <map>
#include <mutex>

#include <drogon/drogon.h>

#include "features/buysell/wallet/activity/MovementRepository.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/others/OtherChain.h"

namespace features::buysell::wallet
{
namespace
{
constexpr int64_t kEveryMs = 25 * 1000;
constexpr int64_t kSlowEveryMs = 60 * 1000;
constexpr size_t kMaxRemembered = 20000;

std::mutex mutex;
std::map<std::string, int64_t> startedAt;

bool due(const std::string &key, int64_t every)
{
    std::lock_guard lock(mutex);
    if (startedAt.size() > kMaxRemembered)
        startedAt.clear();
    auto &last = startedAt[key];
    if (nowMs() - last < every)
        return false;
    last = nowMs();
    return true;
}

drogon::Task<> sync(int64_t walletId, Network network, std::string address)
{
    try
    {
        MovementRepository movements;
        const auto found = co_await otherChain(network.kind)->recent(network, address);
        for (const auto &movement : found)
            co_await movements.addTo(walletId, movement);
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "History of " << network.name << " failed: " << error.what();
    }
}
}

void syncOthers(const Wallet &wallet)
{
    for (const auto &network : networks())
    {
        const auto it = wallet.addresses.find(network.chainId);
        if (network.kind == "evm" || it == wallet.addresses.end())
            continue;
        if (!due(std::to_string(wallet.id) + "/" + std::to_string(network.chainId), network.kind == "ton" || network.kind == "solana" ? kSlowEveryMs : kEveryMs))
            continue;
        drogon::async_run([id = wallet.id, network, address = it->second]() -> drogon::Task<> { co_await sync(id, network, address); });
    }
}
}
