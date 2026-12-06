#pragma once

#include <string>

#include <drogon/HttpController.h>

#include "features/buysell/wallet/fees/FeeService.h"
#include "features/buysell/wallet/vault/WalletService.h"

namespace features::buysell::wallet
{
class FeeController : public drogon::HttpController<FeeController>
{
  public:
    METHOD_LIST_BEGIN
    ADD_METHOD_TO(FeeController::quote, "/v1/wallets/{1}/fee", drogon::Post, "core::auth::AuthFilter");
    ADD_METHOD_TO(FeeController::send, "/v1/wallets/{1}/gasless", drogon::Post, "core::auth::AuthFilter");
    ADD_METHOD_TO(FeeController::swap, "/v1/wallets/{1}/gasless-swap", drogon::Post, "core::auth::AuthFilter");
    METHOD_LIST_END

    drogon::Task<drogon::HttpResponsePtr> quote(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> send(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> swap(drogon::HttpRequestPtr request, std::string walletId);

  private:
    WalletService wallets_;
    FeeService fees_;
};
}
