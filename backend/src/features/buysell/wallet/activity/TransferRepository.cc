#include "features/buysell/wallet/activity/TransferRepository.h"

#include "core/database/Database.h"
#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
namespace
{
const std::string kColumns =
    "t.id, t.hash, t.asset, t.recipient, t.amount, t.nonce, t.status, t.op_hash, t.network_fee, t.service_fee, t.fee_asset, t.chain_id, t.memo, t.type, t.to_asset, t.to_amount, t.to_chain_id, t.to_status, t.to_hash, t.fee_exact, t.route, "
    "(extract(epoch FROM t.created_at) * 1000)::bigint AS created_at";

Transfer transferFromRow(const drogon::orm::Row &row)
{
    return Transfer{row["id"].as<int64_t>(),
                    row["chain_id"].as<int>(),
                    row["hash"].as<std::string>(),
                    row["asset"].as<std::string>(),
                    row["recipient"].as<std::string>(),
                    row["amount"].as<std::string>(),
                    row["nonce"].as<int64_t>(),
                    row["status"].as<std::string>(),
                    row["created_at"].as<int64_t>(),
                    row["op_hash"].as<std::string>(),
                    row["network_fee"].as<std::string>(),
                    row["service_fee"].as<std::string>(),
                    row["fee_asset"].as<std::string>(),
                    row["memo"].as<std::string>(),
                    row["type"].as<std::string>(),
                    row["to_asset"].as<std::string>(),
                    row["to_amount"].as<std::string>(),
                    row["to_chain_id"].as<int>(),
                    row["to_status"].as<std::string>(),
                    row["to_hash"].as<std::string>(),
                    row["fee_exact"].as<bool>(),
                    row["route"].as<std::string>()};
}
}

drogon::Task<bool> TransferRepository::add(int64_t walletId, Transfer transfer)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "INSERT INTO wallet_transfers "
        "(id, wallet_id, chain_id, hash, asset, recipient, amount, nonce, op_hash, network_fee, service_fee, fee_asset, memo, type, to_asset, to_amount, to_chain_id, to_status, route) "
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19) ON CONFLICT DO NOTHING",
        transfer.id,
        walletId,
        transfer.chainId,
        transfer.hash,
        transfer.asset,
        transfer.recipient,
        transfer.amount,
        transfer.nonce,
        transfer.opHash,
        transfer.networkFee,
        transfer.serviceFee,
        transfer.feeAsset,
        transfer.memo,
        transfer.type,
        transfer.toAsset,
        transfer.toAmount,
        transfer.toChainId,
        transfer.toStatus,
        transfer.route);
    co_return rows.affectedRows() > 0;
}

drogon::Task<std::optional<Transfer>> TransferRepository::find(int64_t walletId, std::string hash)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT " + kColumns + " FROM wallet_transfers t WHERE t.wallet_id = $1 AND t.hash = $2", walletId, hash);
    if (rows.empty())
        co_return std::nullopt;
    co_return transferFromRow(rows[0]);
}

drogon::Task<std::optional<Transfer>> TransferRepository::findSent(int64_t walletId, std::string hash)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT " + kColumns + " FROM wallet_transfers t WHERE t.wallet_id = $1 AND (t.hash = $2 OR t.op_hash = $2) AND t.chain_id = ANY($3::int[])",
        walletId,
        hash,
        chainIdList());
    if (rows.empty())
        co_return std::nullopt;
    co_return transferFromRow(rows[0]);
}

drogon::Task<std::vector<Transfer>> TransferRepository::open(int64_t walletId, int limit)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT " + kColumns + " FROM wallet_transfers t WHERE t.wallet_id = $1 AND t.chain_id = ANY($2::int[]) "
        "AND (t.status = 'pending' OR (t.status = 'done' AND t.to_status IN ('pending', 'returning'))) ORDER BY t.created_at DESC LIMIT " +
            std::to_string(limit),
        walletId,
        chainIdList());
    std::vector<Transfer> transfers;
    for (const auto &row : rows)
        transfers.push_back(transferFromRow(row));
    co_return transfers;
}

drogon::Task<std::vector<Transfer>> TransferRepository::list(int64_t walletId, HistoryFilter filter, int limit)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT " + kColumns + " FROM wallet_transfers t WHERE t.wallet_id = $1 AND t.chain_id = ANY($2::int[]) AND ($6::int = 0 OR t.chain_id = $6) "
        "AND ($3::bigint = 0 OR t.created_at >= to_timestamp($3::bigint / 1000.0)) "
        "AND ($4::bigint = 0 OR t.created_at <= to_timestamp($4::bigint / 1000.0)) "
        "AND ($5::text = '' OR t.asset = $5) "
        "AND ($7::bigint = 0 OR ((extract(epoch FROM t.created_at) * 1000)::bigint, t.id) < ($7::bigint, $8::bigint)) "
        "AND (NOT $9::boolean OR t.type IN ('swap', 'bridge')) "
        "ORDER BY (extract(epoch FROM t.created_at) * 1000)::bigint DESC, t.id DESC LIMIT " +
            std::to_string(limit),
        walletId,
        chainIdList(),
        filter.from,
        filter.to,
        filter.asset,
        filter.chainId,
        filter.beforeAt,
        filter.beforeId,
        filter.swapsOnly);
    std::vector<Transfer> transfers;
    for (const auto &row : rows)
        transfers.push_back(transferFromRow(row));
    co_return transfers;
}

drogon::Task<> TransferRepository::setStatus(int64_t id, std::string status)
{
    co_await core::database::client()->execSqlCoro("UPDATE wallet_transfers SET status = $2 WHERE id = $1", id, status);
}

drogon::Task<> TransferRepository::setPaid(int64_t id, std::string networkFee, std::string serviceFee)
{
    co_await core::database::client()->execSqlCoro(
        "UPDATE wallet_transfers SET network_fee = $2, service_fee = $3, fee_exact = TRUE WHERE id = $1", id, networkFee, serviceFee);
}

drogon::Task<> TransferRepository::setArrival(int64_t id, std::string status, std::string hash)
{
    co_await core::database::client()->execSqlCoro("UPDATE wallet_transfers SET to_status = $2, to_hash = $3 WHERE id = $1", id, status, hash);
}

drogon::Task<> TransferRepository::setHash(int64_t id, std::string hash)
{
    co_await core::database::client()->execSqlCoro("UPDATE wallet_transfers SET hash = $2 WHERE id = $1", id, hash);
}

drogon::Task<> TransferRepository::reuse(int64_t id, Transfer transfer)
{
    co_await core::database::client()->execSqlCoro(
        "UPDATE wallet_transfers SET recipient = $2, amount = $3, nonce = $4, network_fee = $5, service_fee = $6, "
        "status = 'pending', fee_exact = FALSE, created_at = now() WHERE id = $1",
        id,
        transfer.recipient,
        transfer.amount,
        transfer.nonce,
        transfer.networkFee,
        transfer.serviceFee);
}
}
