#include "features/buysell/wallet/vault/WalletRepository.h"

#include "core/database/Database.h"

namespace features::buysell::wallet
{
namespace
{
const std::string kColumns =
    "id, name, note, address, (extract(epoch FROM created_at) * 1000)::bigint AS created_at, "
    "COALESCE((extract(epoch FROM deleted_at) * 1000)::bigint, 0) AS deleted_at";

Wallet walletFromRow(const drogon::orm::Row &row)
{
    return Wallet{row["id"].as<int64_t>(),
                  row["name"].as<std::string>(),
                  row["note"].as<std::string>(),
                  row["address"].as<std::string>(),
                  row["created_at"].as<int64_t>(),
                  row["deleted_at"].as<int64_t>(),
                  {}};
}

drogon::Task<> loadAddresses(Wallet *wallet)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT chain_id, address FROM wallet_addresses WHERE wallet_id = $1", wallet->id);
    for (const auto &row : rows)
        wallet->addresses[row["chain_id"].as<int>()] = row["address"].as<std::string>();
}

drogon::Task<std::optional<Wallet>> firstWallet(drogon::orm::Result rows)
{
    if (rows.empty())
        co_return std::nullopt;
    auto wallet = walletFromRow(rows[0]);
    co_await loadAddresses(&wallet);
    co_return wallet;
}
}

drogon::Task<std::optional<Keyring>> WalletRepository::keyring(int64_t userId)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT kdf::text AS kdf, locked_key FROM wallet_keyrings WHERE user_id = $1", userId);
    if (rows.empty())
        co_return std::nullopt;
    co_return Keyring{rows[0]["kdf"].as<std::string>(), rows[0]["locked_key"].as<std::string>()};
}

drogon::Task<bool> WalletRepository::addKeyring(int64_t userId, std::string kdf, std::string lockedKey)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "INSERT INTO wallet_keyrings (user_id, kdf, locked_key) VALUES ($1, $2::jsonb, $3) ON CONFLICT DO NOTHING",
        userId,
        kdf,
        lockedKey);
    co_return rows.affectedRows() > 0;
}

drogon::Task<std::vector<Wallet>> WalletRepository::list(int64_t userId)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT " + kColumns + " FROM wallets WHERE user_id = $1 ORDER BY wallets.id", userId);
    std::vector<Wallet> wallets;
    for (const auto &row : rows)
        wallets.push_back(walletFromRow(row));
    for (auto &wallet : wallets)
        co_await loadAddresses(&wallet);
    co_return wallets;
}

drogon::Task<std::optional<Wallet>> WalletRepository::find(int64_t walletId, int64_t userId)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT " + kColumns + " FROM wallets WHERE id = $1 AND user_id = $2", walletId, userId);
    co_return co_await firstWallet(rows);
}

drogon::Task<std::optional<Wallet>> WalletRepository::add(int64_t id,
                                                          int64_t userId,
                                                          std::string name,
                                                          std::string note,
                                                          std::string address,
                                                          std::string lockedPhrase,
                                                          std::string keyring)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "INSERT INTO wallets (id, user_id, name, note, address, locked_phrase, keyring) VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, '')::jsonb) "
        "ON CONFLICT DO NOTHING RETURNING " +
            kColumns,
        id,
        userId,
        name,
        note,
        address,
        lockedPhrase,
        keyring);
    co_return co_await firstWallet(rows);
}

drogon::Task<std::optional<WalletProtection>> WalletRepository::protection(int64_t walletId, int64_t userId)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT locked_phrase, (keyring->'kdf')::text AS kdf, keyring->>'lockedKey' AS locked_key FROM wallets WHERE id = $1 AND user_id = $2",
        walletId, userId);
    if (rows.empty()) co_return std::nullopt;
    WalletProtection result{rows[0]["locked_phrase"].as<std::string>(), std::nullopt};
    if (!rows[0]["kdf"].isNull()) result.keyring = Keyring{rows[0]["kdf"].as<std::string>(), rows[0]["locked_key"].as<std::string>()};
    co_return result;
}

drogon::Task<bool> WalletRepository::changeKeyring(int64_t walletId, int64_t userId, std::string keyring, std::string expected, std::string lockedPhrase, std::string expectedPhrase)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "UPDATE wallets SET keyring = $3::jsonb, locked_phrase = $5 WHERE id = $1 AND user_id = $2 AND keyring IS NOT DISTINCT FROM NULLIF($4, '')::jsonb AND locked_phrase = $6",
        walletId, userId, keyring, expected, lockedPhrase, expectedPhrase);
    co_return rows.affectedRows() == 1;
}

drogon::Task<> WalletRepository::addAddress(int64_t walletId, int chainId, std::string address)
{
    co_await core::database::client()->execSqlCoro(
        "INSERT INTO wallet_addresses (wallet_id, chain_id, address) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        walletId,
        chainId,
        address);
}

drogon::Task<std::optional<std::string>> WalletRepository::lockedPhrase(int64_t walletId, int64_t userId)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT locked_phrase FROM wallets WHERE id = $1 AND user_id = $2", walletId, userId);
    if (rows.empty())
        co_return std::nullopt;
    co_return rows[0]["locked_phrase"].as<std::string>();
}

drogon::Task<std::optional<Wallet>> WalletRepository::rename(int64_t walletId,
                                                             int64_t userId,
                                                             std::string name,
                                                             std::string note)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "UPDATE wallets SET name = $3, note = $4 WHERE id = $1 AND user_id = $2 RETURNING " + kColumns,
        walletId,
        userId,
        name,
        note);
    co_return co_await firstWallet(rows);
}

drogon::Task<std::optional<Wallet>> WalletRepository::setDeleted(int64_t walletId, int64_t userId, bool deleted)
{
    const std::string change = deleted ? "COALESCE(deleted_at, now())" : "NULL";
    const auto rows = co_await core::database::client()->execSqlCoro(
        "UPDATE wallets SET deleted_at = " + change + " WHERE id = $1 AND user_id = $2 RETURNING " + kColumns,
        walletId,
        userId);
    co_return co_await firstWallet(rows);
}
}
