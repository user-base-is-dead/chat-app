#include "features/buysell/wallet/contacts/ContactController.h"

#include "core/auth/AuthFilter.h"
#include "core/http/ApiError.h"
#include "core/http/Params.h"
#include "core/text/Text.h"
#include "features/buysell/wallet/chain/Network.h"
#include "features/buysell/wallet/chain/others/AddressCode.h"

namespace features::buysell::wallet
{
using core::auth::currentUserId;
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;
using core::http::requireJson;
using core::http::stringField;

drogon::Task<drogon::HttpResponsePtr> ContactController::list(drogon::HttpRequestPtr request)
{
    Json::Value reply;
    reply["contacts"] = co_await contacts_.list(currentUserId(request));
    co_return jsonResponse(reply);
}

drogon::Task<drogon::HttpResponsePtr> ContactController::add(drogon::HttpRequestPtr request)
{
    try
    {
        const auto &body = requireJson(request);
        const auto name = core::text::trim(stringField(body, "name"));
        const auto address = core::text::trim(stringField(body, "address"));
        const auto memo = core::text::trim(stringField(body, "memo"));
        const auto chainId = body["chainId"].isInt() ? body["chainId"].asInt() : 0;
        const auto *network = findNetwork(chainId);
        if (name.empty() || core::text::characterCount(name) > 40)
            throw ApiError(drogon::k400BadRequest, "invalid_value", "Name must be 1 to 40 characters");
        if (!network || !isCoinAddress(chainId, address))
            throw ApiError(drogon::k400BadRequest, "invalid_address", "Enter a valid address for this network");
        if (core::text::characterCount(memo) > 100)
            throw ApiError(drogon::k400BadRequest, "invalid_value", "The memo is too long");
        const bool added = co_await contacts_.add(currentUserId(request), name, network->kind, chainId, address, memo);
        if (!added)
            throw ApiError(drogon::k409Conflict, "too_many_contacts", "You can save up to 200 addresses");
        Json::Value reply;
        reply["contacts"] = co_await contacts_.list(currentUserId(request));
        co_return jsonResponse(reply, drogon::k201Created);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> ContactController::remove(drogon::HttpRequestPtr request, std::string contactId)
{
    try
    {
        co_await contacts_.remove(currentUserId(request), core::http::parseId(contactId, "contactId"));
        Json::Value reply;
        reply["contacts"] = co_await contacts_.list(currentUserId(request));
        co_return jsonResponse(reply);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
