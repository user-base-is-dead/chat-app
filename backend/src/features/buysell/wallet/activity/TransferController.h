#pragma once

#include <string>

#include <drogon/HttpController.h>

#include "features/buysell/wallet/activity/TransferService.h"
#include "features/buysell/wallet/vault/WalletService.h"

namespace features::buysell::wallet
{
class TransferController : public drogon::HttpController<TransferController>
{
  public:
    METHOD_LIST_BEGIN
    ADD_METHOD_TO(TransferController::list, "/v1/wallets/{1}/transfers", drogon::Get, "core::auth::AuthFilter");
    ADD_METHOD_TO(TransferController::send, "/v1/wallets/{1}/transfers", drogon::Post, "core::auth::AuthFilter");
    ADD_METHOD_TO(TransferController::summary, "/v1/wallets/{1}/summary", drogon::Get, "core::auth::AuthFilter");
    METHOD_LIST_END

    drogon::Task<drogon::HttpResponsePtr> list(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> summary(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> send(drogon::HttpRequestPtr request, std::string walletId);

  private:
    WalletService wallets_;
    TransferService transfers_;
};
}
