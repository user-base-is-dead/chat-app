#pragma once

#include <string>

#include <drogon/HttpController.h>

#include "features/buysell/wallet/swap/BridgeService.h"
#include "features/buysell/wallet/swap/RouteService.h"
#include "features/buysell/wallet/swap/SwapService.h"
#include "features/buysell/wallet/vault/WalletService.h"

namespace features::buysell::wallet
{
class SwapController : public drogon::HttpController<SwapController>
{
  public:
    METHOD_LIST_BEGIN
    ADD_METHOD_TO(SwapController::networks, "/v1/swaps/networks", drogon::Get, "core::auth::AuthFilter");
    ADD_METHOD_TO(SwapController::run, "/v1/wallets/{1}/swap/{2}", drogon::Post, "core::auth::AuthFilter");
    METHOD_LIST_END

    drogon::Task<drogon::HttpResponsePtr> networks(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> run(drogon::HttpRequestPtr request, std::string walletId, std::string step);

  private:
    WalletService wallets_;
    SwapService swaps_;
    BridgeService bridges_;
    RouteService routes_;
};
}
