#include "features/buysell/wallet/swap/SwapController.h"

#include "core/auth/AuthFilter.h"
#include "core/http/ApiError.h"
#include "core/http/Params.h"
#include "core/http/RateLimit.h"

namespace features::buysell::wallet
{
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;

namespace
{
constexpr size_t kStepsPerMinute = 120;
}

drogon::Task<drogon::HttpResponsePtr> SwapController::networks(drogon::HttpRequestPtr)
{
    Json::Value reply;
    reply["networks"] = swapNetworks();
    reply["between"] = bridgeNetworks();
    reply["routes"] = routeCoins();
    co_return jsonResponse(reply);
}

drogon::Task<drogon::HttpResponsePtr> SwapController::run(drogon::HttpRequestPtr request, std::string walletId, std::string step)
{
    try
    {
        const auto &body = core::http::requireJson(request);
        core::http::takeTurn("wallet.swap", core::auth::currentUserId(request), kStepsPerMinute);
        const auto wallet = co_await wallets_.require(core::http::parseId(walletId, "walletId"), core::auth::currentUserId(request));
        if (step == "quote")
            co_return jsonResponse(co_await swaps_.quote(wallet, body));
        if (step == "between")
            co_return jsonResponse(co_await bridges_.quote(wallet, body));
        if (step == "lifi")
            co_return jsonResponse(co_await routes_.lifi(wallet, body));
        if (step == "thor")
            co_return jsonResponse(co_await routes_.thor(wallet, body));
        if (step == "build")
            co_return jsonResponse(co_await swaps_.build(wallet, body));
        if (step == "prepare")
            co_return jsonResponse(co_await swaps_.prepare(wallet, body));
        throw ApiError(drogon::k404NotFound, "not_found", "Not found");
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
