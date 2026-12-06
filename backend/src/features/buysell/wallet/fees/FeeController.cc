#include "features/buysell/wallet/fees/FeeController.h"

#include "core/auth/AuthFilter.h"
#include "core/http/ApiError.h"
#include "core/http/Params.h"
#include "features/buysell/wallet/activity/TransferService.h"

namespace features::buysell::wallet
{
using core::auth::currentUserId;
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;
using core::http::parseId;
using core::http::requireJson;
using core::http::stringField;

drogon::Task<drogon::HttpResponsePtr> FeeController::quote(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto &body = requireJson(request);
        const auto userId = currentUserId(request);
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), userId);
        const bool swap = body.get("use", "").asString() == "swap";
        co_return jsonResponse(co_await fees_.quote(userId, wallet, swap ? "" : stringField(body, "recipient"), swap));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> FeeController::send(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto &body = requireJson(request);
        const auto userId = currentUserId(request);
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), userId);
        const auto transfer = co_await fees_.send(userId, wallet, body);
        co_return jsonResponse(toJson(transfer), drogon::k201Created);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> FeeController::swap(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto &body = requireJson(request);
        const auto userId = currentUserId(request);
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), userId);
        const auto transfer = co_await fees_.swap(userId, wallet, body);
        co_return jsonResponse(toJson(transfer), drogon::k201Created);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
