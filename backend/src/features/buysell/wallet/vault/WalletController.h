#pragma once

#include <string>

#include <drogon/HttpController.h>

#include "features/buysell/wallet/vault/WalletService.h"

namespace features::buysell::wallet
{
class WalletController : public drogon::HttpController<WalletController>
{
  public:
    METHOD_LIST_BEGIN
    ADD_METHOD_TO(WalletController::overview, "/v1/wallets", drogon::Get, "core::auth::AuthFilter");
    ADD_METHOD_TO(WalletController::create, "/v1/wallets", drogon::Post, "core::auth::AuthFilter");
    ADD_METHOD_TO(WalletController::addKeyring, "/v1/wallets/keyring", drogon::Post, "core::auth::AuthFilter");
    ADD_METHOD_TO(WalletController::update, "/v1/wallets/{1}", drogon::Patch, "core::auth::AuthFilter");
    ADD_METHOD_TO(WalletController::remove, "/v1/wallets/{1}", drogon::Delete, "core::auth::AuthFilter");
    ADD_METHOD_TO(WalletController::restore, "/v1/wallets/{1}/restore", drogon::Post, "core::auth::AuthFilter");
    ADD_METHOD_TO(WalletController::addAddresses, "/v1/wallets/{1}/addresses", drogon::Post, "core::auth::AuthFilter");
    ADD_METHOD_TO(WalletController::phrase, "/v1/wallets/{1}/phrase", drogon::Get, "core::auth::AuthFilter");
    ADD_METHOD_TO(WalletController::order, "/v1/wallets/order", drogon::Get, drogon::Put, "core::auth::AuthFilter");
    METHOD_LIST_END

    drogon::Task<drogon::HttpResponsePtr> order(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> overview(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> create(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> addKeyring(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> update(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> remove(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> restore(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> addAddresses(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> phrase(drogon::HttpRequestPtr request, std::string walletId);

  private:
    WalletService service_;
};
}
