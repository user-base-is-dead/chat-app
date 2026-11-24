#pragma once

#include <string>

#include <drogon/HttpController.h>

#include "features/buysell/wallet/chain/ChainService.h"
#include "features/buysell/wallet/chain/LogoService.h"
#include "features/buysell/wallet/vault/WalletService.h"

namespace features::buysell::wallet
{
class ChainController : public drogon::HttpController<ChainController>
{
  public:
    METHOD_LIST_BEGIN
    ADD_METHOD_TO(ChainController::balances, "/v1/wallets/{1}/balances", drogon::Get, "core::auth::AuthFilter");
    ADD_METHOD_TO(ChainController::addToken, "/v1/wallets/{1}/tokens", drogon::Post, "core::auth::AuthFilter");
    ADD_METHOD_TO(ChainController::removeToken, "/v1/wallets/{1}/tokens", drogon::Delete, "core::auth::AuthFilter");
    ADD_METHOD_TO(ChainController::logo, "/v1/tokens/logo", drogon::Get, "core::auth::AuthFilter");
    ADD_METHOD_TO(ChainController::search, "/v1/tokens", drogon::Get, "core::auth::AuthFilter");
    ADD_METHOD_TO(ChainController::quote, "/v1/wallets/{1}/quote", drogon::Post, "core::auth::AuthFilter");
    METHOD_LIST_END

    drogon::Task<drogon::HttpResponsePtr> balances(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> addToken(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> removeToken(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> logo(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> search(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> quote(drogon::HttpRequestPtr request, std::string walletId);

  private:
    WalletService wallets_;
    ChainService chain_;
    LogoService logos_;
};
}
