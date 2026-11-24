#include "features/buysell/wallet/marks/MarkRepository.h"

#include "core/database/Database.h"

namespace features::buysell::wallet
{
drogon::Task<Json::Value> MarkRepository::list(int64_t walletId)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT asset, mark FROM wallet_marks WHERE wallet_id = $1 LIMIT 1000", walletId);
    Json::Value marks(Json::objectValue);
    for (const auto &row : rows)
        marks[row["asset"].as<std::string>()] = row["mark"].as<std::string>();
    co_return marks;
}

drogon::Task<> MarkRepository::set(int64_t walletId, std::string asset, std::string mark)
{
    if (mark.empty())
        co_await core::database::client()->execSqlCoro("DELETE FROM wallet_marks WHERE wallet_id = $1 AND asset = $2", walletId, asset);
    else
        co_await core::database::client()->execSqlCoro(
            "INSERT INTO wallet_marks (wallet_id, asset, mark) VALUES ($1, $2, $3) ON CONFLICT (wallet_id, asset) DO UPDATE SET mark = $3",
            walletId,
            asset,
            mark);
}
}
