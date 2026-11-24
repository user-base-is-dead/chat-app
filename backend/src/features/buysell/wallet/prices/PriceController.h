#pragma once

#include <string>

#include <drogon/HttpController.h>

#include "features/buysell/wallet/prices/PriceService.h"

namespace features::buysell::wallet
{
class PriceController : public drogon::HttpController<PriceController>
{
  public:
    METHOD_LIST_BEGIN
    ADD_METHOD_TO(PriceController::history, "/v1/prices/{1}/{2}", drogon::Get, "core::auth::AuthFilter");
    ADD_METHOD_TO(PriceController::tokens, "/v1/prices/tokens", drogon::Post, "core::auth::AuthFilter");
    METHOD_LIST_END

    drogon::Task<drogon::HttpResponsePtr> history(drogon::HttpRequestPtr request, std::string asset, std::string range);

    drogon::Task<drogon::HttpResponsePtr> tokens(drogon::HttpRequestPtr request);

  private:
    PriceService service_;
};
}
