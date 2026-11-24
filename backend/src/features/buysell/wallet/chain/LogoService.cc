#include "features/buysell/wallet/chain/LogoService.h"

#include <map>
#include <mutex>

#include <drogon/utils/Utilities.h>

#include "features/buysell/wallet/chain/ListedTokens.h"
#include "features/buysell/wallet/chain/others/ChainHttp.h"

namespace features::buysell::wallet
{
namespace
{
constexpr auto kHost = "https://raw.githubusercontent.com/trustwallet/assets/master/blockchains";
constexpr size_t kMaxBytes = 200 * 1024;
constexpr size_t kMaxSaved = 600;

const std::map<int, std::string> kFolders = {{56, "smartchain"}, {1, "ethereum"}, {137, "polygon"}, {42161, "arbitrum"}, {8453, "base"}, {10, "optimism"}, {43114, "avalanchec"}, {1000001950, "tron"}, {1000005010, "solana"}, {1000006070, "ton"}};

std::mutex mutex;
std::map<std::string, std::string> saved;

std::string folderOf(int chainId)
{
    const auto it = kFolders.find(chainId);
    if (it != kFolders.end())
        return it->second;
    const auto *network = findNetwork(chainId);
    return network ? network->more["slug"].asString() : "";
}
}

drogon::Task<std::string> LogoService::image(std::string tokenId)
{
    const auto *token = listedById(tokenId);
    if (!token)
        co_return "";
    {
        std::lock_guard lock(mutex);
        const auto it = saved.find(tokenId);
        if (it != saved.end())
            co_return it->second;
    }
    ChainHttp http;
    const auto reply = co_await http.get(kHost, "/" + folderOf(token->coin.chainId) + "/assets/" + token->folder + "/logo.png");
    std::string image;
    if (reply.status == 200 && reply.text.size() <= kMaxBytes && reply.text.rfind("\x89PNG", 0) == 0)
        image = "data:image/png;base64," + drogon::utils::base64Encode(reply.text);
    if (image.empty() && reply.status != 404)
        co_return "";
    std::lock_guard lock(mutex);
    if (saved.size() > kMaxSaved)
        saved.clear();
    saved[tokenId] = image;
    co_return image;
}
}
