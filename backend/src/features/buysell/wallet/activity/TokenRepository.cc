#include "features/buysell/wallet/activity/TokenRepository.h"

#include "core/database/Database.h"

namespace features::buysell::wallet
{
drogon::Task<> TokenRepository::add(int64_t walletId, int chainId, std::string contract)
{
    co_await core::database::client()->execSqlCoro(
        "INSERT INTO wallet_tokens (wallet_id, chain_id, contract) SELECT $1, $2, $3 "
        "WHERE (SELECT count(*) FROM wallet_tokens WHERE wallet_id = $1 AND chain_id = $2) < 50 ON CONFLICT DO NOTHING",
        walletId,
        chainId,
        contract);
}

drogon::Task<> TokenRepository::remove(int64_t walletId, int chainId, std::string contract)
{
    co_await core::database::client()->execSqlCoro(
        "DELETE FROM wallet_tokens WHERE wallet_id = $1 AND chain_id = $2 AND contract = $3", walletId, chainId, contract);
}

drogon::Task<std::vector<std::string>> TokenRepository::held(int chainId)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT DISTINCT contract FROM wallet_tokens WHERE chain_id = $1 LIMIT 500", chainId);
    std::vector<std::string> contracts;
    for (const auto &row : rows)
        contracts.push_back(row["contract"].as<std::string>());
    co_return contracts;
}

drogon::Task<std::vector<std::string>> TokenRepository::list(int64_t walletId, int chainId)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT contract FROM wallet_tokens WHERE wallet_id = $1 AND chain_id = $2 ORDER BY found_at DESC LIMIT 50", walletId, chainId);
    std::vector<std::string> contracts;
    for (const auto &row : rows)
        contracts.push_back(row["contract"].as<std::string>());
    co_return contracts;
}
}
