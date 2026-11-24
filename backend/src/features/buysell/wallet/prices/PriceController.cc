#include "features/buysell/wallet/prices/PriceController.h"

#include "core/http/ApiError.h"
#include "core/http/Params.h"

namespace features::buysell::wallet
{
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;

drogon::Task<drogon::HttpResponsePtr> PriceController::tokens(drogon::HttpRequestPtr request)
{
    try
    {
        const auto &body = core::http::requireJson(request);
        std::vector<std::string> ids;
        for (const auto &id : body["ids"])
        {
            if (id.isString() && ids.size() < 60)
                ids.push_back(id.asString());
        }
        co_return jsonResponse(co_await service_.tokens(ids));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> PriceController::history(drogon::HttpRequestPtr, std::string asset, std::string range)
{
    try
    {
        co_return jsonResponse(co_await service_.history(asset, range));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
