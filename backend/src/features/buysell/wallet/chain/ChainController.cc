#include "features/buysell/wallet/chain/ChainController.h"

#include "core/auth/AuthFilter.h"
#include "core/http/ApiError.h"
#include "core/http/Params.h"
#include "core/http/RateLimit.h"
#include "features/buysell/wallet/chain/ListedTokens.h"

namespace features::buysell::wallet
{
using core::auth::currentUserId;
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;
using core::http::parseId;
using core::http::requireJson;
using core::http::stringField;

namespace
{
constexpr size_t kQuotesPerMinute = 60;
}

drogon::Task<drogon::HttpResponsePtr> ChainController::balances(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), currentUserId(request));
        const auto chainId = static_cast<int>(parseId(request->getParameter("chain"), "chain"));
        co_return jsonResponse(co_await chain_.balances(chainId, wallet));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> ChainController::addToken(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto &body = requireJson(request);
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), currentUserId(request));
        co_await chain_.addToken(body["chainId"].isInt() ? body["chainId"].asInt() : 0, wallet, stringField(body, "contract"));
        co_return drogon::HttpResponse::newHttpResponse(drogon::k204NoContent, drogon::CT_NONE);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> ChainController::removeToken(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), currentUserId(request));
        const auto chainId = static_cast<int>(parseId(request->getParameter("chain"), "chain"));
        co_await chain_.removeToken(chainId, wallet, request->getParameter("contract"));
        co_return drogon::HttpResponse::newHttpResponse(drogon::k204NoContent, drogon::CT_NONE);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> ChainController::logo(drogon::HttpRequestPtr request)
{
    Json::Value reply;
    try
    {
        reply["image"] = co_await logos_.image(request->getParameter("id"));
    }
    catch (const ChainUnavailable &)
    {
        reply["image"] = "";
    }
    co_return jsonResponse(reply);
}

drogon::Task<drogon::HttpResponsePtr> ChainController::search(drogon::HttpRequestPtr request)
{
    const auto text = request->getParameter("q");
    Json::Value reply;
    reply["tokens"] = Json::Value(Json::arrayValue);
    if (!text.empty() && text.size() <= 64)
    {
        for (const auto *token : searchTokens(text, 40))
            reply["tokens"].append(toJson(*token));
    }
    co_return jsonResponse(reply);
}

drogon::Task<drogon::HttpResponsePtr> ChainController::quote(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto &body = requireJson(request);
        core::http::takeTurn("wallet.quote", currentUserId(request), kQuotesPerMinute);
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), currentUserId(request));
        co_return jsonResponse(co_await chain_.quote(
            body["chainId"].isInt() ? body["chainId"].asInt() : 0,
            wallet,
            stringField(body, "asset"),
            stringField(body, "recipient"),
            stringField(body, "amount")));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
