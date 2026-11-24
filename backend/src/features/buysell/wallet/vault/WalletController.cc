#include "features/buysell/wallet/vault/WalletController.h"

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
using core::http::requireJson;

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
        Json::Value reply;
        reply["lockedPhrase"] = co_await service_.lockedPhrase(parseId(walletId, "walletId"), currentUserId(request));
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
