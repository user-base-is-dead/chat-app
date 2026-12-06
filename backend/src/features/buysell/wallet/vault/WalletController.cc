#include "features/buysell/wallet/vault/WalletController.h"

#include <set>
#include <json/writer.h>

#include "core/auth/AuthFilter.h"
#include "core/database/Database.h"
#include "features/realtime/Hub.h"
#include "core/http/ApiError.h"
#include "core/http/Params.h"

namespace features::buysell::wallet
{
using core::auth::currentUserId;
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;
using core::http::parseId;
using core::http::requireJson;

drogon::Task<drogon::HttpResponsePtr> WalletController::order(drogon::HttpRequestPtr request)
{
    try
    {
        const auto userId = currentUserId(request);
        const auto db = core::database::client();
        bool changed = false;
        if (request->method() == drogon::Put)
        {
            const auto &body = requireJson(request);
            const auto &ids = body["ids"];
            if (!ids.isArray() || ids.size() > 1000)
                throw ApiError(drogon::k400BadRequest, "invalid_order", "Wallet order is not valid");
            std::set<int64_t> unique;
            for (const auto &id : ids)
            {
                if (!id.isString() || !unique.insert(parseId(id.asString(), "walletId")).second)
                    throw ApiError(drogon::k400BadRequest, "invalid_order", "Wallet order is not valid");
            }
            Json::StreamWriterBuilder writer;
            writer["indentation"] = "";
            const auto saved = co_await db->execSqlCoro(
                "INSERT INTO wallet_orders (user_id, ids) SELECT $1, COALESCE(jsonb_agg(e.id ORDER BY e.pos), '[]'::jsonb) "
                "FROM jsonb_array_elements_text($2::jsonb) WITH ORDINALITY AS e(id, pos) "
                "JOIN wallets w ON w.id = e.id::bigint AND w.user_id = $1 AND w.deleted_at IS NULL "
                "ON CONFLICT (user_id) DO UPDATE SET ids = EXCLUDED.ids, revision = wallet_orders.revision + 1 "
                "WHERE NOT $3::boolean", userId, Json::writeString(writer, ids), body.get("ifEmpty", false).asBool());
            changed = saved.affectedRows() > 0;
        }

        Json::Value data;
        data["revision"] = "0";
        data["ids"] = Json::Value(Json::arrayValue);
        const auto orderRows = co_await db->execSqlCoro(
            "SELECT o.revision, e.id FROM wallet_orders o LEFT JOIN LATERAL "
            "jsonb_array_elements_text(o.ids) WITH ORDINALITY AS e(id, pos) ON true "
            "WHERE o.user_id = $1 ORDER BY e.pos", userId);
        for (const auto &row : orderRows)
        {
            data["revision"] = std::to_string(row["revision"].as<int64_t>());
            if (!row["id"].isNull())
                data["ids"].append(row["id"].as<std::string>());
        }
        if (changed)
            realtime::hub().send(userId, "wallet.order", data);
        auto response = jsonResponse(data);
        response->addHeader("Cache-Control", "no-store");
        co_return response;
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> WalletController::overview(drogon::HttpRequestPtr request)
{
    auto response = jsonResponse(co_await service_.overview(currentUserId(request)));
    response->addHeader("Cache-Control", "no-store");
    co_return response;
}

drogon::Task<drogon::HttpResponsePtr> WalletController::create(drogon::HttpRequestPtr request)
{
    try
    {
        const auto &body = requireJson(request);
        const auto wallet = co_await service_.create(currentUserId(request), body);
        co_return jsonResponse(toJson(wallet), drogon::k201Created);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> WalletController::addKeyring(drogon::HttpRequestPtr request)
{
    try
    {
        const auto &body = requireJson(request);
        co_await service_.addKeyring(currentUserId(request), body);
        co_return drogon::HttpResponse::newHttpResponse(drogon::k204NoContent, drogon::CT_NONE);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> WalletController::update(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto &body = requireJson(request);
        const auto wallet = co_await service_.update(parseId(walletId, "walletId"), currentUserId(request), body);
        co_return jsonResponse(toJson(wallet));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> WalletController::remove(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto wallet = co_await service_.setDeleted(parseId(walletId, "walletId"), currentUserId(request), true);
        co_return jsonResponse(toJson(wallet));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> WalletController::restore(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto wallet = co_await service_.setDeleted(parseId(walletId, "walletId"), currentUserId(request), false);
        co_return jsonResponse(toJson(wallet));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> WalletController::addAddresses(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto &body = requireJson(request);
        const auto wallet = co_await service_.addAddresses(parseId(walletId, "walletId"), currentUserId(request), body);
        co_return jsonResponse(toJson(wallet));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> WalletController::phrase(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto reply = co_await service_.protection(parseId(walletId, "walletId"), currentUserId(request));
        auto response = jsonResponse(reply);
        response->addHeader("Cache-Control", "no-store");
        co_return response;
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
