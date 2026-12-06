#include "features/buysell/wallet/activity/MovementRepository.h"

#include "core/database/Database.h"
#include "core/id/Snowflake.h"
#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
namespace
{
const std::string kNotSentHere =
    "NOT EXISTS (SELECT 1 FROM wallet_transfers t WHERE t.wallet_id = m.wallet_id AND t.hash = m.hash)";
}

drogon::Task<std::vector<std::string>> MovementRepository::addresses()
{
    const auto rows = co_await core::database::client()->execSqlCoro("SELECT DISTINCT lower(address) AS address FROM wallets");
    std::vector<std::string> addresses;
    for (const auto &row : rows)
        addresses.push_back(row["address"].as<std::string>());
    co_return addresses;
}

drogon::Task<std::optional<int64_t>> MovementRepository::scannedBlock(int chainId)
{
    const auto rows = co_await core::database::client()->execSqlCoro("SELECT block FROM wallet_scans WHERE chain_id = $1", chainId);
    if (rows.empty())
        co_return std::nullopt;
    co_return rows[0]["block"].as<int64_t>();
}

drogon::Task<> MovementRepository::setScannedBlock(int chainId, int64_t block)
{
    co_await core::database::client()->execSqlCoro(
        "INSERT INTO wallet_scans (chain_id, block) VALUES ($1, $2) ON CONFLICT (chain_id) DO UPDATE SET block = $2",
        chainId,
        block);
}

drogon::Task<> MovementRepository::add(std::string address, int chainId, Movement movement)
{
    const auto owners = co_await core::database::client()->execSqlCoro(
        "SELECT id FROM wallets WHERE lower(address) = $1", address);
    movement.chainId = chainId;
    for (const auto &owner : owners)
        co_await addTo(owner["id"].as<int64_t>(), movement);
}

drogon::Task<std::optional<std::string>> MovementRepository::historyCursor(int64_t walletId, int chainId, std::string stream)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT cursor FROM wallet_history_sync WHERE wallet_id = $1 AND chain_id = $2 AND stream = $3",
        walletId, chainId, stream);
    if (rows.empty())
        co_return std::nullopt;
    co_return rows[0]["cursor"].as<std::string>();
}

drogon::Task<> MovementRepository::setHistoryCursor(int64_t walletId, int chainId, std::string stream, std::string cursor)
{
    co_await core::database::client()->execSqlCoro(
        "INSERT INTO wallet_history_sync (wallet_id, chain_id, stream, cursor) VALUES ($1, $2, $3, $4) "
        "ON CONFLICT (wallet_id, chain_id, stream) DO UPDATE SET cursor = EXCLUDED.cursor",
        walletId, chainId, stream, cursor);
}

drogon::Task<bool> MovementRepository::has(int64_t walletId, int chainId, std::string hash, std::string direction, std::string asset, std::string amount)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT 1 FROM wallet_movements WHERE wallet_id = $1 AND chain_id = $2 AND hash = $3 AND direction = $4 AND asset = $5 AND amount = $6 LIMIT 1",
        walletId, chainId, hash, direction, asset, amount);
    co_return !rows.empty();
}

drogon::Task<std::vector<OutsideSwap>> MovementRepository::outsideSwaps(int64_t walletId, HistoryFilter filter, int limit)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT o.id, o.chain_id, o.hash, o.asset, o.amount, i.asset AS to_asset, i.amount AS to_amount, "
        "(extract(epoch FROM o.created_at) * 1000)::bigint AS at FROM wallet_movements o "
        "JOIN LATERAL (SELECT asset, amount FROM wallet_movements i WHERE i.wallet_id = o.wallet_id AND i.chain_id = o.chain_id "
        "AND i.hash = o.hash AND i.direction = 'in' AND i.asset <> o.asset ORDER BY i.log_index DESC LIMIT 1) i ON true "
        "WHERE o.wallet_id = $1 AND o.direction = 'out' AND o.chain_id = ANY($2::int[]) AND ($5::int = 0 OR o.chain_id = $5) "
        "AND NOT EXISTS (SELECT 1 FROM wallet_transfers t WHERE t.wallet_id = o.wallet_id AND t.hash = o.hash) "
        "AND NOT EXISTS (SELECT 1 FROM wallet_movements e WHERE e.wallet_id = o.wallet_id AND e.chain_id = o.chain_id AND e.hash = o.hash "
        "AND e.direction = 'out' AND (e.log_index < o.log_index OR (e.log_index = o.log_index AND e.id < o.id))) "
        "AND ($3::bigint = 0 OR o.created_at >= to_timestamp($3::bigint / 1000.0)) "
        "AND ($4::bigint = 0 OR o.created_at <= to_timestamp($4::bigint / 1000.0)) "
        "AND ($6::text = '' OR o.asset = $6 OR i.asset = $6) "
        "AND ($7::bigint = 0 OR ((extract(epoch FROM o.created_at) * 1000)::bigint, o.id) < ($7::bigint, $8::bigint)) "
        "ORDER BY (extract(epoch FROM o.created_at) * 1000)::bigint DESC, o.id DESC LIMIT " + std::to_string(limit),
        walletId,
        chainIdList(),
        filter.from,
        filter.to,
        filter.chainId,
        filter.asset,
        filter.beforeAt,
        filter.beforeId);
    std::vector<OutsideSwap> swaps;
    for (const auto &row : rows)
        swaps.push_back(OutsideSwap{row["id"].as<int64_t>(),
                                    row["chain_id"].as<int>(),
                                    row["hash"].as<std::string>(),
                                    row["asset"].as<std::string>(),
                                    row["amount"].as<std::string>(),
                                    row["to_asset"].as<std::string>(),
                                    row["to_amount"].as<std::string>(),
                                    row["at"].as<int64_t>()});
    co_return swaps;
}

drogon::Task<> MovementRepository::addTo(int64_t walletId, Movement movement)
{
    co_await core::database::client()->execSqlCoro(
        "INSERT INTO wallet_movements "
        "(id, wallet_id, chain_id, direction, hash, log_index, asset, peer, amount, created_at) "
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, to_timestamp($10::bigint / 1000.0)) ON CONFLICT DO NOTHING",
        core::id::next(),
        walletId,
        movement.chainId,
        movement.direction,
        movement.hash,
        movement.logIndex,
        movement.asset,
        movement.peer,
        movement.amount,
        movement.createdAt);
}

drogon::Task<std::vector<Movement>> MovementRepository::listOwn(int64_t walletId, HistoryFilter filter, int limit)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT m.id, m.chain_id, m.direction, m.hash, m.log_index, m.asset, m.peer, m.amount, "
        "(extract(epoch FROM m.created_at) * 1000)::bigint AS at "
        "FROM wallet_movements m WHERE m.wallet_id = $1 AND m.chain_id = ANY($2::int[]) AND ($7::int = 0 OR m.chain_id = $7) "
        "AND ($3::bigint = 0 OR m.created_at >= to_timestamp($3::bigint / 1000.0)) "
        "AND ($4::bigint = 0 OR m.created_at <= to_timestamp($4::bigint / 1000.0)) "
        "AND ($5::text = '' OR m.direction = $5) AND ($6::text = '' OR m.asset = $6) AND " +
            kNotSentHere + " AND ($8::bigint = 0 OR ((extract(epoch FROM m.created_at) * 1000)::bigint, m.id) < ($8::bigint, $9::bigint)) "
            "ORDER BY (extract(epoch FROM m.created_at) * 1000)::bigint DESC, m.id DESC LIMIT " + std::to_string(limit),
        walletId,
        chainIdList(),
        filter.from,
        filter.to,
        filter.direction,
        filter.asset,
        filter.chainId,
        filter.beforeAt,
        filter.beforeId);
    std::vector<Movement> movements;
    for (const auto &row : rows)
        movements.push_back(Movement{row["id"].as<int64_t>(),
                                     row["chain_id"].as<int>(),
                                     row["direction"].as<std::string>(),
                                     row["hash"].as<std::string>(),
                                     row["log_index"].as<int64_t>(),
                                     row["asset"].as<std::string>(),
                                     row["peer"].as<std::string>(),
                                     row["amount"].as<std::string>(),
                                     row["at"].as<int64_t>()});
    co_return movements;
}

drogon::Task<std::vector<Change>> MovementRepository::lastDay(int64_t walletId)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT (extract(epoch FROM created_at) * 1000)::bigint AS at, chain_id, asset, "
        "CASE WHEN direction = 'in' THEN amount ELSE '-' || amount END AS amount "
        "FROM wallet_movements WHERE wallet_id = $1 AND chain_id = ANY($2::int[]) "
        "AND created_at > now() - interval '25 hours' ORDER BY created_at DESC LIMIT 1000",
        walletId,
        chainIdList());
    std::vector<Change> changes;
    for (const auto &row : rows)
        changes.push_back(Change{
            row["at"].as<int64_t>(), row["chain_id"].as<int>(), row["asset"].as<std::string>(), row["amount"].as<std::string>()});
    co_return changes;
}
}
