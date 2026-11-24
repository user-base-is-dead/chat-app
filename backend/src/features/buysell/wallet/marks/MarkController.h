#pragma once

#include <string>

#include <drogon/HttpController.h>

#include "features/buysell/wallet/marks/MarkRepository.h"
#include "features/buysell/wallet/vault/WalletService.h"

namespace features::buysell::wallet
{
class MarkController : public drogon::HttpController<MarkController>
{
  public:
    METHOD_LIST_BEGIN
    ADD_METHOD_TO(MarkController::list, "/v1/wallets/{1}/marks", drogon::Get, "core::auth::AuthFilter");
    ADD_METHOD_TO(MarkController::set, "/v1/wallets/{1}/marks", drogon::Post, "core::auth::AuthFilter");
    METHOD_LIST_END

    drogon::Task<drogon::HttpResponsePtr> list(drogon::HttpRequestPtr request, std::string walletId);
    drogon::Task<drogon::HttpResponsePtr> set(drogon::HttpRequestPtr request, std::string walletId);

  private:
    WalletService wallets_;
    MarkRepository marks_;
};
}
