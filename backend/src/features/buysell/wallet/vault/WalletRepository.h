#pragma once

#include <cstdint>
#include <map>
#include <optional>
#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>

namespace features::buysell::wallet
{
struct Keyring
{
    std::string kdf;
    std::string lockedKey;
};

struct Wallet
{
    int64_t id;
    std::string name;
    std::string note;
    std::string address;
    int64_t createdAt;
    int64_t deletedAt;
    std::map<int, std::string> addresses;
};

class WalletRepository
{
  public:
    drogon::Task<std::optional<Keyring>> keyring(int64_t userId);
    drogon::Task<bool> addKeyring(int64_t userId, std::string kdf, std::string lockedKey);
    drogon::Task<std::vector<Wallet>> list(int64_t userId);
    drogon::Task<std::optional<Wallet>> find(int64_t walletId, int64_t userId);
    drogon::Task<std::optional<Wallet>> add(int64_t id,
                                            int64_t userId,
                                            std::string name,
                                            std::string note,
                                            std::string address,
                                            std::string lockedPhrase);
    drogon::Task<> addAddress(int64_t walletId, int chainId, std::string address);
    drogon::Task<std::optional<std::string>> lockedPhrase(int64_t walletId, int64_t userId);
    drogon::Task<std::optional<Wallet>> rename(int64_t walletId, int64_t userId, std::string name, std::string note);
    drogon::Task<std::optional<Wallet>> setDeleted(int64_t walletId, int64_t userId, bool deleted);
};
}
