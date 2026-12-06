#include "core/app/AppVersions.h"

#include <algorithm>
#include <chrono>
#include <memory>
#include <mutex>
#include <unordered_map>
#include <vector>

#include <drogon/drogon.h>
#include <json/reader.h>

#include "core/app/ApkCheck.h"
#include "core/database/Database.h"

namespace core::app
{
namespace
{
constexpr double kRefreshSeconds = 10.0;
constexpr auto kVersionInfoMaxAge = std::chrono::seconds(30);

struct Rule
{
    int minVersion = 0;
    std::vector<int> blocked;
};

std::mutex mutex;
std::unordered_map<std::string, Rule> rules;
std::unordered_map<std::string, std::string> stamps;
std::unordered_map<std::string, std::shared_ptr<const Json::Value>> versions;
std::chrono::steady_clock::time_point refreshedAt;
std::function<void(const std::string &)> listener;
bool loaded = false;

int parseVersion(const std::string &value)
{
    if (value.empty() || value.size() > 9 ||
        !std::all_of(value.begin(), value.end(), [](unsigned char digit) { return std::isdigit(digit); }))
        return -1;
    return std::stoi(value);
}

Json::Value parseJson(const std::string &text, Json::Value fallback)
{
    Json::Value value;
    Json::CharReaderBuilder builder;
    std::string errors;
    std::unique_ptr<Json::CharReader> reader(builder.newCharReader());
    return reader->parse(text.data(), text.data() + text.size(), &value, &errors) ? value : fallback;
}

Json::Value releaseInfo(const drogon::orm::Row &row)
{
    Json::Value body;
    body["latest"] = Json::nullValue;
    body["releases"] = Json::arrayValue;
    const auto releases = parseJson(row["releases"].as<std::string>(), Json::arrayValue);
    for (const auto &release : releases)
    {
        if (!releaseFileMatches(release["downloadUrl"].asString(), release["versionCode"].asInt()))
            continue;
        if (body["latest"].isNull())
            body["latest"] = release;
        auto item = release;
        item.removeMember("downloadUrl");
        item.removeMember("playUrl");
        body["releases"].append(std::move(item));
    }
    return body;
}

void refresh()
{
    const auto startedAt = std::chrono::steady_clock::now();
    database::client()->execSqlAsync(
        "SELECT p.platform, p.min_version, to_json(p.blocked_versions)::text AS blocked, p.flags::text AS flags, "
        "COALESCE((SELECT json_agg(row_to_json(r) ORDER BY r.\"versionCode\" DESC) FROM ("
        "SELECT version_code AS \"versionCode\", version_name AS \"versionName\", notes, download_url AS \"downloadUrl\", "
        "play_url AS \"playUrl\", (extract(epoch FROM created_at) * 1000)::bigint AS \"createdAt\" "
        "FROM app_releases WHERE platform = p.platform ORDER BY version_code DESC LIMIT 20"
        ") r), '[]'::json)::text AS releases "
        "FROM app_platforms p",
        [startedAt](const drogon::orm::Result &result) {
            std::unordered_map<std::string, Rule> next;
            std::unordered_map<std::string, std::string> nextStamps;
            std::unordered_map<std::string, std::shared_ptr<const Json::Value>> nextVersions;
            for (const auto &row : result)
            {
                const auto platform = row["platform"].as<std::string>();
                const auto blocked = row["blocked"].as<std::string>();
                const auto flags = row["flags"].as<std::string>();
                auto body = releaseInfo(row);
                const auto latest = body["latest"].isNull() ? 0 : body["latest"]["versionCode"].asInt();
                auto minVersion = row["min_version"].as<int>();
                if (platform == "android" && minVersion > latest)
                {
                    if (minVersion > 0)
                        LOG_WARN << "min_version " << minVersion << " is above the newest good android release " << latest;
                    minVersion = latest;
                }
                body["minVersion"] = minVersion;
                body["blocked"] = Json::arrayValue;
                body["flags"] = parseJson(flags, Json::objectValue);
                Rule rule{minVersion, {}};
                const auto blockedVersions = parseJson(blocked, Json::arrayValue);
                for (const auto &code : blockedVersions)
                {
                    if (!code.isInt())
                        continue;
                    rule.blocked.push_back(code.asInt());
                    body["blocked"].append(code);
                }
                next.emplace(platform, std::move(rule));
                nextStamps.emplace(platform, std::to_string(minVersion) + "|" + blocked + "|" + flags + "|" +
                                             std::to_string(latest));
                nextVersions.emplace(platform, std::make_shared<const Json::Value>(std::move(body)));
            }
            std::vector<std::string> changed;
            std::function<void(const std::string &)> notify;
            {
                std::lock_guard lock(mutex);
                if (startedAt < refreshedAt)
                    return;
                if (loaded)
                    for (const auto &[platform, stamp] : nextStamps)
                    {
                        const auto it = stamps.find(platform);
                        if (it == stamps.end() || it->second != stamp)
                            changed.push_back(platform);
                    }
                rules = std::move(next);
                stamps = std::move(nextStamps);
                versions = std::move(nextVersions);
                refreshedAt = startedAt;
                loaded = true;
                notify = listener;
            }
            if (notify)
                for (const auto &platform : changed)
                    notify(platform);
        },
        [](const drogon::orm::DrogonDbException &error) { LOG_WARN << "Version rules not loaded: " << error.base().what(); });
}
}

void onVersionChange(std::function<void(const std::string &platform)> next)
{
    std::lock_guard lock(mutex);
    listener = std::move(next);
}

void startVersionWatch()
{
    drogon::app().getLoop()->queueInLoop(refresh);
    drogon::app().getLoop()->runEvery(kRefreshSeconds, refresh);
}

bool allowed(const std::string &platform, const std::string &version)
{
    const auto code = parseVersion(version);
    if (code < 0)
        return false;
    std::lock_guard lock(mutex);
    if (!loaded)
        return true;
    const auto it = rules.find(platform);
    if (it == rules.end())
        return false;
    const auto &rule = it->second;
    return code >= rule.minVersion && std::find(rule.blocked.begin(), rule.blocked.end(), code) == rule.blocked.end();
}

std::optional<Json::Value> versionInfo(const std::string &platform)
{
    std::shared_ptr<const Json::Value> version;
    {
        std::lock_guard lock(mutex);
        if (!loaded || std::chrono::steady_clock::now() - refreshedAt >= kVersionInfoMaxAge)
            return std::nullopt;
        const auto it = versions.find(platform);
        if (it != versions.end())
            version = it->second;
    }
    return version ? *version : Json::Value();
}
}
