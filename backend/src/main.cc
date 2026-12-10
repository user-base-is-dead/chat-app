#include <algorithm>
#include <cctype>

#include <drogon/drogon.h>

#include "core/app/AppVersions.h"
#include "core/config/Settings.h"
#include "core/http/ApiError.h"
#include "core/http/RateLimit.h"
#include "core/database/Database.h"
#include "core/security/Password.h"
#include "features/buysell/wallet/activity/MovementScanner.h"
#include "features/buysell/wallet/chain/ListedTokens.h"
#include "features/buysell/wallet/chain/Network.h"
#include "features/realtime/Hub.h"

namespace
{
bool isWalletPath(std::string path)
{
    std::transform(path.begin(), path.end(), path.begin(), [](unsigned char letter) { return std::tolower(letter); });
    for (const char *part : {"/v1/wallets", "/v1/swaps"})
    {
        if (path.rfind(part, 0) == 0)
            return true;
    }
    return false;
}
}

int main()
{
    drogon::app().loadConfigFile(core::config::configFile());
    drogon::app().setFileTypes({});
    core::config::load();
    core::security::init();
    features::buysell::wallet::loadNetworks();
    features::buysell::wallet::loadCoins();
    features::buysell::wallet::loadListedTokens();

    drogon::app().registerHandler(
        "/v1/health",
        [](const drogon::HttpRequestPtr &, std::function<void(const drogon::HttpResponsePtr &)> &&callback) {
            auto shared = std::make_shared<std::function<void(const drogon::HttpResponsePtr &)>>(std::move(callback));
            core::database::client()->execSqlAsync(
                "SELECT 1",
                [shared](const drogon::orm::Result &) {
                    Json::Value body;
                    body["status"] = "ok";
                    body["database"] = "ok";
                    (*shared)(drogon::HttpResponse::newHttpJsonResponse(body));
                },
                [shared](const drogon::orm::DrogonDbException &) {
                    Json::Value body;
                    body["status"] = "error";
                    body["database"] = "down";
                    auto response = drogon::HttpResponse::newHttpJsonResponse(body);
                    response->setStatusCode(drogon::k503ServiceUnavailable);
                    (*shared)(response);
                });
        },
        {drogon::Get});

    drogon::app().registerPreSendingAdvice(
        [](const drogon::HttpRequestPtr &, const drogon::HttpResponsePtr &response) {
            if (response->getHeader("cache-control").empty())
                response->addHeader("Cache-Control", "no-store");
            response->addHeader("X-Content-Type-Options", "nosniff");
            response->addHeader("X-Frame-Options", "DENY");
            response->addHeader("Referrer-Policy", "no-referrer");
        });

    drogon::app().registerPostRoutingAdvice(
        [](const drogon::HttpRequestPtr &request, drogon::AdviceCallback &&stop, drogon::AdviceChainCallback &&next) {
            const auto &path = request->path();
            if (core::config::settings().walletLocalOnly && isWalletPath(path) &&
                (!request->peerAddr().isLoopbackIp() || core::http::viaProxy(request)))
            {
                stop(core::http::errorResponse(core::http::ApiError(
                    drogon::k403Forbidden, "wallet_local_only", "The wallet works only on the main computer for now")));
                return;
            }
            const bool open = path == "/v1/health" || path == "/v1/app/version" || path.rfind("/v1/app/download/", 0) == 0 || path == "/v1/ws" ||
                              (request->method() == drogon::Get && path.rfind("/v1/media/", 0) == 0);
            if (open || core::app::allowed(request->getHeader("x-app-platform"), request->getHeader("x-app-version")))
            {
                next();
                return;
            }
            stop(core::http::errorResponse(core::http::ApiError(
                drogon::k426UpgradeRequired, "update_required", "Please update Civenth to keep using it")));
        });
    drogon::app().registerBeginningAdvice([] {
        core::app::onVersionChange([](const std::string &platform) {
            Json::Value data;
            data["platform"] = platform;
            features::realtime::hub().broadcast("app.version", data);
        });
        core::app::startVersionWatch();
        features::buysell::wallet::startMovementScanner();
    });

    drogon::app().run();
}
