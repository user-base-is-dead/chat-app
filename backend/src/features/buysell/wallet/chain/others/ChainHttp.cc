#include "features/buysell/wallet/chain/others/ChainHttp.h"

#include <algorithm>
#include <map>
#include <mutex>
#include <sstream>

#include <drogon/HttpClient.h>
#include <drogon/drogon.h>
#include <json/reader.h>
#include <json/writer.h>

#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"

namespace features::buysell::wallet
{
namespace
{
constexpr double kTimeout = 10.0;
constexpr int64_t kMaxWaitMs = 12000;

std::mutex mutex;
std::map<std::string, int64_t> nextSlot;

int64_t gapFor(const std::string &host)
{
    if (host.find("toncenter") != std::string::npos)
        return 1300;
    if (host.find("solana") != std::string::npos)
        return 450;
    if (host == "https://deep-index.moralis.io")
        return 1000;
    if (host.find("trongrid") != std::string::npos)
        return 340;
    return 60;
}

int64_t reserveSlot(const std::string &host)
{
    std::lock_guard lock(mutex);
    const auto now = nowMs();
    auto &slot = nextSlot[host];
    const auto start = std::max(slot, now);
    if (start - now > kMaxWaitMs)
        throw ChainUnavailable();
    slot = start + gapFor(host);
    return start - now;
}

drogon::Task<HttpReply> send(std::string base, std::string path, drogon::HttpMethod method, std::string body, std::string type,
                            std::string apiKey = "", bool returnHttpErrors = false)
{
    const auto slash = base.find('/', 8);
    const auto host = base.substr(0, slash);
    const auto prefix = slash == std::string::npos ? std::string() : base.substr(slash);
    const auto wait = reserveSlot(host);
    if (wait > 0)
        co_await drogon::sleepCoro(drogon::app().getLoop(), wait / 1000.0);

    auto request = drogon::HttpRequest::newHttpRequest();
    request->setMethod(method);
    request->setPathEncode(false);
    request->setPath(prefix + path);
    request->addHeader("accept", "application/json");
    request->addHeader("user-agent", "wallet-backend");
    if (!apiKey.empty())
        request->addHeader("X-API-Key", apiKey);
    if (method == drogon::Post)
    {
        request->setContentTypeString(type);
        request->setBody(body);
    }
    HttpReply reply;
    try
    {
        const auto response = co_await hostClient(host)->sendRequestCoro(request, kTimeout);
        reply.status = static_cast<int>(response->getStatusCode());
        reply.text = std::string(response->body());
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Chain host failed " << host << ": " << error.what();
        throw ChainUnavailable();
    }
    if (!returnHttpErrors && (reply.status == 429 || reply.status >= 502))
    {
        LOG_WARN << "Chain host answered " << reply.status << " " << host;
        throw ChainUnavailable();
    }
    if (reply.text.empty() || (reply.text[0] != '{' && reply.text[0] != '[' && reply.text.size() > 4096))
        co_return reply;
    Json::CharReaderBuilder builder;
    std::istringstream stream(reply.text);
    std::string errors;
    Json::parseFromStream(builder, stream, &reply.json, &errors);
    co_return reply;
}
}

std::string compactJson(const Json::Value &value)
{
    Json::StreamWriterBuilder builder;
    builder["indentation"] = "";
    return Json::writeString(builder, value);
}

std::string queryValue(const std::string &value)
{
    return drogon::utils::urlEncodeComponent(value);
}

std::string numberText(const Json::Value &value)
{
    if (value.isString())
        return isAmount(value.asString()) ? value.asString() : "0";
    if (value.isUInt64())
        return std::to_string(value.asUInt64());
    return "0";
}

int64_t numberOf(const Json::Value &value)
{
    if (value.isInt64())
        return value.asInt64();
    if (value.isString())
    {
        try
        {
            return std::stoll(value.asString());
        }
        catch (const std::exception &)
        {
            return 0;
        }
    }
    return value.isDouble() ? static_cast<int64_t>(value.asDouble()) : 0;
}

unsigned __int128 unitsOf(const std::string &text)
{
    unsigned __int128 value = 0;
    if (text.size() > 37)
        return value;
    for (const char digit : text)
    {
        if (digit < '0' || digit > '9')
            return 0;
        value = value * 10 + static_cast<unsigned>(digit - '0');
    }
    return value;
}

drogon::Task<HttpReply> ChainHttp::get(std::string base, std::string path)
{
    co_return co_await send(base, path, drogon::Get, "", "");
}

drogon::Task<HttpReply> ChainHttp::post(std::string base, std::string path, std::string body, std::string type, bool returnHttpErrors)
{
    co_return co_await send(base, path, drogon::Post, body, type, "", returnHttpErrors);
}

drogon::Task<Json::Value> ChainHttp::getJson(std::string base, std::string path, std::string apiKey)
{
    const auto reply = co_await send(base, path, drogon::Get, "", "", apiKey);
    if (reply.status != 200 || reply.json.isNull())
        throw ChainUnavailable();
    co_return reply.json;
}

drogon::Task<Json::Value> ChainHttp::postJson(std::string base, std::string path, Json::Value body)
{
    const auto reply = co_await send(base, path, drogon::Post, compactJson(body), "application/json");
    if (reply.status != 200 || reply.json.isNull())
    {
        LOG_WARN << "Chain host answered " << reply.status << " " << base.substr(0, base.find('/', 8)) << ": " << reply.text.substr(0, 200);
        throw ChainUnavailable();
    }
    co_return reply.json;
}
}
