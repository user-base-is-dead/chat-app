#include "features/buysell/wallet/activity/TransferController.h"

#include "core/auth/AuthFilter.h"
#include "core/http/ApiError.h"
#include "core/http/Params.h"
#include "core/http/RateLimit.h"

namespace features::buysell::wallet
{
using core::auth::currentUserId;
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;
using core::http::parseId;
using core::http::requireJson;

namespace
{
constexpr size_t kSendsPerMinute = 20;

HistoryFilter filterOf(const drogon::HttpRequestPtr &request)
{
    HistoryFilter filter;
    filter.from = core::http::parseOptionalId(request->getParameter("from"), "from");
    filter.to = core::http::parseOptionalId(request->getParameter("to"), "to");
    filter.beforeAt = core::http::parseOptionalId(request->getParameter("beforeAt"), "beforeAt");
    filter.beforeId = core::http::parseOptionalId(request->getParameter("beforeId"), "beforeId");
    if ((filter.beforeAt == 0) != (filter.beforeId == 0))
        throw ApiError(drogon::k400BadRequest, "invalid_value", "History cursor is incomplete");
    filter.direction = request->getParameter("direction");
    filter.asset = request->getParameter("asset");
    filter.chainId = static_cast<int>(core::http::parseOptionalId(request->getParameter("chain"), "chain"));
    const auto kind = request->getParameter("kind");
    if (!kind.empty() && kind != "swaps")
        throw ApiError(drogon::k400BadRequest, "invalid_value", "History type is not valid");
    filter.swapsOnly = kind == "swaps";
    filter.reportFees = request->getParameter("fees") == "1";
    if (!filter.direction.empty() && filter.direction != "in" && filter.direction != "out")
        throw ApiError(drogon::k400BadRequest, "invalid_value", "Direction is not valid");
    if (filter.asset.size() > 120)
        throw ApiError(drogon::k400BadRequest, "invalid_value", "Coin is not valid");
    return filter;
}
}

drogon::Task<drogon::HttpResponsePtr> TransferController::list(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), currentUserId(request));
        const auto hash = request->getParameter("hash");
        if (hash.size() > 100)
            throw ApiError(drogon::k400BadRequest, "invalid_value", "Transfer is not valid");
        if (!hash.empty())
            co_return jsonResponse(co_await transfers_.one(wallet, hash));
        co_return jsonResponse(co_await transfers_.activity(wallet, filterOf(request)));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> TransferController::summary(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), currentUserId(request));
        const auto timezone = request->getParameter("tz");
        if (timezone.empty() || timezone.size() > 64 ||
            timezone.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_+-/") != std::string::npos)
            throw ApiError(drogon::k400BadRequest, "invalid_value", "Time zone is not valid");
        co_return jsonResponse(co_await transfers_.summary(wallet, filterOf(request), timezone));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
    catch (const drogon::orm::DrogonDbException &error)
    {
        LOG_WARN << "Summary failed: " << error.base().what();
        co_return errorResponse(ApiError(drogon::k400BadRequest, "invalid_value", "This period is not valid"));
    }
}

drogon::Task<drogon::HttpResponsePtr> TransferController::send(drogon::HttpRequestPtr request, std::string walletId)
{
    try
    {
        const auto &body = requireJson(request);
        core::http::takeTurn("wallet.send", currentUserId(request), kSendsPerMinute);
        const auto wallet = co_await wallets_.require(parseId(walletId, "walletId"), currentUserId(request));
        const auto transfer = co_await transfers_.send(wallet, body);
        co_return jsonResponse(toJson(transfer), drogon::k201Created);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
