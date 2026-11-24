#include "features/buysell/wallet/contacts/ContactRepository.h"

#include "core/database/Database.h"
#include "core/id/Snowflake.h"

namespace features::buysell::wallet
{
drogon::Task<Json::Value> ContactRepository::list(int64_t userId)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "SELECT id, name, kind, chain_id, address, memo FROM wallet_contacts WHERE user_id = $1 ORDER BY lower(name), id", userId);
    Json::Value contacts(Json::arrayValue);
    for (const auto &row : rows)
    {
        Json::Value contact;
        contact["id"] = std::to_string(row["id"].as<int64_t>());
        contact["name"] = row["name"].as<std::string>();
        contact["kind"] = row["kind"].as<std::string>();
        contact["chainId"] = row["chain_id"].as<int>();
        contact["address"] = row["address"].as<std::string>();
        contact["memo"] = row["memo"].as<std::string>();
        contacts.append(contact);
    }
    co_return contacts;
}

drogon::Task<bool> ContactRepository::add(int64_t userId,
                                          std::string name,
                                          std::string kind,
                                          int chainId,
                                          std::string address,
                                          std::string memo)
{
    const auto rows = co_await core::database::client()->execSqlCoro(
        "INSERT INTO wallet_contacts (id, user_id, name, kind, chain_id, address, memo) SELECT $1, $2, $3, $4, $5, $6, $7 "
        "WHERE (SELECT count(*) FROM wallet_contacts WHERE user_id = $2) < 200",
        core::id::next(),
        userId,
        name,
        kind,
        chainId,
        address,
        memo);
    co_return rows.affectedRows() > 0;
}

drogon::Task<> ContactRepository::remove(int64_t userId, int64_t contactId)
{
    co_await core::database::client()->execSqlCoro("DELETE FROM wallet_contacts WHERE id = $1 AND user_id = $2", contactId, userId);
}
}
