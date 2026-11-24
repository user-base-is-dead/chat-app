#include "features/buysell/wallet/marks/MarkController.h"

#include "core/auth/AuthFilter.h"
#include "core/http/ApiError.h"
#include "core/http/Params.h"

namespace features::buysell::wallet
{
using core::auth::currentUserId;
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;
using core::http::parseId;
using core::http::stringField;

drogon::Task<drogon::HttpResponsePtr> MarkController::list(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), currentUserId(request));
        Json::Value reply;
        reply["marks"] = co_await marks_.list(wallet.id);
        co_return jsonResponse(reply);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> MarkController::set(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto &body = core::http::requireJson(request);
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), currentUserId(request));
        const auto asset = stringField(body, "asset");
        const auto mark = stringField(body, "mark");
        if (asset.empty() || asset.size() > 120 || (!mark.empty() && mark != "favourite" && mark != "hidden"))
            throw ApiError(drogon::k400BadRequest, "invalid_value", "This change is not valid");
        co_await marks_.set(wallet.id, asset, mark);
        Json::Value reply;
        reply["marks"] = co_await marks_.list(wallet.id);
        co_return jsonResponse(reply);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
