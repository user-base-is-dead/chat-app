#include "features/buysell/wallet/activity/SummaryRepository.h"

#include "core/database/Database.h"
#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
namespace
{
const std::string kEntries =
    "WITH entries AS ("
    "SELECT m.created_at, m.chain_id, m.asset, m.direction, m.amount::numeric AS amount, 0::numeric AS fee, '' AS fee_asset "
    "FROM wallet_movements m "
    "WHERE m.wallet_id = $1 AND m.chain_id = ANY($2::int[]) AND ($3::text = '' OR m.asset = $3) AND (m.direction = 'in' OR NOT EXISTS "
    "(SELECT 1 FROM wallet_transfers t WHERE t.wallet_id = m.wallet_id AND t.hash = m.hash)) "
    "UNION ALL "
    "SELECT t.created_at, t.chain_id, t.asset, 'out', t.amount::numeric, t.network_fee::numeric + t.service_fee::numeric, t.fee_asset "
    "FROM wallet_transfers t "
    "WHERE t.wallet_id = $1 AND t.chain_id = ANY($2::int[]) AND ($3::text = '' OR t.asset = $3) AND t.status = 'done' AND t.type <> 'approve') ";
}

drogon::Task<Summary> SummaryRepository::summary(int64_t walletId, HistoryFilter filter, std::string timezone)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        kEntries +
            "SELECT to_char(created_at AT TIME ZONE $6::text, 'YYYY-MM') AS month, chain_id, asset, fee_asset, "
            "COALESCE(sum(amount) FILTER (WHERE direction = 'in'), 0)::text AS received, "
            "COALESCE(sum(amount) FILTER (WHERE direction = 'out'), 0)::text AS sent, "
            "COALESCE(sum(fee), 0)::text AS fees FROM entries "
            "WHERE ($4::bigint = 0 OR created_at >= to_timestamp($4::bigint / 1000.0)) "
            "AND ($5::bigint = 0 OR created_at <= to_timestamp($5::bigint / 1000.0)) "
            "GROUP BY 1, 2, 3, 4 ORDER BY 1 DESC, 2, 3",
        walletId,
        chainIdList(),
        filter.asset,
        filter.from,
        filter.to,
        timezone);
    Summary summary{{}, 0};
    for (const auto &row : rows)
        summary.rows.push_back(SummaryRow{row["month"].as<std::string>(),
                                          row["chain_id"].as<int>(),
                                          row["asset"].as<std::string>(),
                                          row["fee_asset"].as<std::string>(),
                                          row["received"].as<std::string>(),
                                          row["sent"].as<std::string>(),
                                          row["fees"].as<std::string>()});
    const auto first = co_await core::database::client()->execSqlCoro(
        kEntries + "SELECT COALESCE((extract(epoch FROM min(created_at)) * 1000)::bigint, 0) AS at FROM entries",
        walletId,
        chainIdList(),
        filter.asset);
    summary.firstAt = first[0]["at"].as<int64_t>();
    co_return summary;
}
}
