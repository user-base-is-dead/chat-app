#include "features/app/AppController.h"

#include <algorithm>
#include <filesystem>
#include <fstream>

#include "core/app/AppVersions.h"
#include "core/database/Database.h"
#include "core/http/ApiError.h"

namespace features::app
{
drogon::Task<drogon::HttpResponsePtr> AppController::version(drogon::HttpRequestPtr request)
{
    const auto platform = request->getParameter("platform");
    if (platform != "android" && platform != "web")
        co_return core::http::errorResponse(
            core::http::ApiError(drogon::k400BadRequest, "invalid_platform", "platform must be android or web"));
    if (request->getParameter("history") == "1")
    {
        const auto releases = co_await core::database::client()->execSqlCoro(
            "SELECT version_code, version_name, notes, (extract(epoch FROM created_at) * 1000)::bigint AS created_at_ms "
            "FROM app_releases WHERE platform = $1 ORDER BY version_code DESC",
            platform);
        Json::Value body(Json::objectValue);
        Json::Value history(Json::arrayValue);
        for (const auto &row : releases)
        {
            Json::Value release(Json::objectValue);
            release["versionCode"] = row["version_code"].as<int>();
            release["versionName"] = row["version_name"].as<std::string>();
            release["notes"] = row["notes"].as<std::string>();
            release["createdAt"] = static_cast<Json::Int64>(row["created_at_ms"].as<int64_t>());
            history.append(std::move(release));
        }
        body["history"] = std::move(history);
        co_return core::http::jsonResponse(body);
    }
    const auto version = core::app::versionInfo(platform);
    if (!version)
        co_return core::http::errorResponse(
            core::http::ApiError(drogon::k503ServiceUnavailable, "version_unavailable", "Version information is temporarily unavailable"));
    co_return core::http::jsonResponse(*version);
}

drogon::Task<drogon::HttpResponsePtr> AppController::download(drogon::HttpRequestPtr, std::string name)
{
    const auto valid = !name.empty() && name.size() <= 80 && name.ends_with(".apk") && name[0] != '.' &&
                       std::all_of(name.begin(), name.end(), [](const char c) {
                           return std::isalnum(static_cast<unsigned char>(c)) || c == '.' || c == '-' || c == '_';
                       });
    const auto path = std::filesystem::path("releases") / name;
    if (!valid || !std::filesystem::is_regular_file(path))
        co_return core::http::errorResponse(core::http::ApiError(drogon::k404NotFound, "not_found", "File not found"));
    std::ifstream file(path, std::ios::binary | std::ios::ate);
    const auto size = file.tellg();
    if (size <= 0)
        co_return core::http::errorResponse(core::http::ApiError(drogon::k500InternalServerError, "download_failed", "Could not read release file"));
    std::string body(static_cast<size_t>(size), '\0');
    file.seekg(0);
    if (!file.read(body.data(), static_cast<std::streamsize>(body.size())))
        co_return core::http::errorResponse(core::http::ApiError(drogon::k500InternalServerError, "download_failed", "Could not read release file"));
    auto response = drogon::HttpResponse::newHttpResponse();
    response->setContentTypeString("application/vnd.android.package-archive");
    response->addHeader("Content-Disposition", "attachment; filename=\"" + name + "\"");
    response->setBody(std::move(body));
    co_return response;
}
}
