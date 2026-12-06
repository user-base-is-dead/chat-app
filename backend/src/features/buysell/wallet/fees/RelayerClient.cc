#include "features/buysell/wallet/fees/RelayerClient.h"

#include <fstream>

#include <drogon/HttpClient.h>
#include <drogon/drogon.h>
#include <json/writer.h>

#include "core/config/Settings.h"
#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
namespace
{
constexpr double kTimeout = 30.0;

std::string accessKey()
{
    std::ifstream file(core::config::settings().relayerAccessFile);
    std::string key;
    std::getline(file, key);
    return key;
}

std::string compact(const Json::Value &value)
{
    Json::StreamWriterBuilder builder;
    builder["indentation"] = "";
    return Json::writeString(builder, value);
}
}

drogon::Task<RelayerReply> RelayerClient::request(drogon::HttpMethod method,
                                                  std::string path,
                                                  std::string body,
                                                  Json::Value *reply)
{
    RelayerReply result;
    auto request = drogon::HttpRequest::newHttpRequest();
    request->setMethod(method);
    request->setPath(path);
    request->addHeader("x-relayer-key", accessKey());
    if (!body.empty())
    {
        request->setContentTypeCode(drogon::CT_APPLICATION_JSON);
        request->setBody(body);
    }
    try
    {
        const auto client = drogon::HttpClient::newHttpClient(core::config::settings().relayerUrl);
        const auto response = co_await client->sendRequestCoro(request, kTimeout);
        const auto json = response->getJsonObject();
        if (!json || !json->isObject())
            co_return result;
        const auto status = response->getStatusCode();
        if (status != drogon::k200OK && status != drogon::k409Conflict)
        {
            LOG_WARN << "Relayer answered " << status << " for " << path;
            co_return result;
        }
        result.reached = true;
        if (status == drogon::k409Conflict)
        {
            result.code = json->get("code", "rejected").asString();
            result.message = json->get("message", "The network rejected this transfer").asString();
            co_return result;
        }
        if ((*json)["hash"].isString())
            result.hash = (*json)["hash"].asString();
        if (reply)
            *reply = *json;
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Relayer not reachable: " << error.what();
    }
    co_return result;
}

drogon::Task<RelayerStatus> RelayerClient::status()
{
    Json::Value reply;
    RelayerStatus status;
    const auto result = co_await request(drogon::Get, "/status", "", &reply);
    if (!result.reached || !reply["collector"].isString() || !isAddress(reply["collector"].asString()) ||
        !reply["chainId"].isInt() || reply["chainId"].asInt() != homeNetwork().chainId)
        co_return status;
    status.ready = reply["ready"].isBool() && reply["ready"].asBool();
    status.collector = reply["collector"].asString();
    co_return status;
}

drogon::Task<RelayerReply> RelayerClient::send(Json::Value body)
{
    co_return co_await request(drogon::Post, "/send", compact(body), nullptr);
}

drogon::Task<RelayerReply> RelayerClient::swap(Json::Value body)
{
    co_return co_await request(drogon::Post, "/swap", compact(body), nullptr);
}

drogon::Task<RelayerReply> RelayerClient::sentHash(std::string opHash)
{
    co_return co_await request(drogon::Get, "/sent/" + opHash, "", nullptr);
}
}
