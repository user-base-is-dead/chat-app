#include "features/buysell/wallet/chain/ChainClient.h"

#include <map>
#include <mutex>
#include <sstream>
#include <utility>

#include <drogon/HttpClient.h>
#include <json/reader.h>
#include <json/writer.h>

#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
namespace
{
constexpr double kTimeout = 8.0;

std::string compact(const Json::Value &value)
{
    Json::StreamWriterBuilder builder;
    builder["indentation"] = "";
    return Json::writeString(builder, value);
}

Json::Value requestBody(const std::vector<ChainCall> &calls)
{
    Json::Value body(Json::arrayValue);
    for (size_t i = 0; i < calls.size(); ++i)
    {
        Json::Value item;
        item["jsonrpc"] = "2.0";
        item["id"] = static_cast<int>(i);
        item["method"] = calls[i].method;
        item["params"] = calls[i].params;
        body.append(item);
    }
    return body;
}

std::vector<ChainResult> parseReply(const std::string &text, size_t count)
{
    Json::Value reply;
    Json::CharReaderBuilder builder;
    std::istringstream stream(text);
    std::string errors;
    if (!Json::parseFromStream(builder, stream, &reply, &errors) || !reply.isArray() || reply.size() != count)
        throw ChainUnavailable();

    std::vector<ChainResult> results(count);
    std::vector<bool> filled(count, false);
    for (const auto &item : reply)
    {
        if (!item.isObject() || !item["id"].isInt())
            throw ChainUnavailable();
        const auto index = item["id"].asInt();
        if (index < 0 || static_cast<size_t>(index) >= count || filled[index])
            throw ChainUnavailable();
        filled[index] = true;
        if (item.isMember("error") && item["error"].isObject())
            results[index].error = item["error"].get("message", "error").asString();
        else
            results[index].value = item["result"];
    }
    return results;
}

drogon::Task<std::vector<ChainResult>> sendTo(std::string host, std::string body, size_t count)
{
    const auto slash = host.find('/', 8);
    const auto path = slash == std::string::npos ? std::string("/") : host.substr(slash);
    auto request = drogon::HttpRequest::newHttpRequest();
    request->setMethod(drogon::Post);
    request->setPathEncode(false);
    request->setPath(path);
    request->setContentTypeCode(drogon::CT_APPLICATION_JSON);
    request->setBody(body);
    const auto response = co_await hostClient(host.substr(0, slash))->sendRequestCoro(request, kTimeout);
    if (response->getStatusCode() != drogon::k200OK)
        throw std::runtime_error("HTTP " + std::to_string(static_cast<int>(response->getStatusCode())));
    co_return parseReply(std::string(response->body()), count);
}
}

std::shared_ptr<drogon::HttpClient> hostClient(const std::string &host)
{
    using ClientKey = std::pair<trantor::EventLoop *, std::string>;
    static auto &clients = *new std::map<ClientKey, std::shared_ptr<drogon::HttpClient>>();
    static std::mutex clientsLock;
    auto *const loop = trantor::EventLoop::getEventLoopOfCurrentThread();
    std::lock_guard lock(clientsLock);
    auto &client = clients[ClientKey{loop, host}];
    if (!client)
        client = drogon::HttpClient::newHttpClient(host, loop);
    return client;
}

ChainUnavailable::ChainUnavailable() : std::runtime_error("The blockchain could not be reached")
{
}

drogon::Task<std::vector<ChainResult>> ChainClient::callAll(Network network, std::vector<ChainCall> calls)
{
    const auto body = compact(requestBody(calls));
    const auto hosts = chainHosts(network);
    for (const auto &host : hosts)
    {
        try
        {
            co_return co_await sendTo(host, body, calls.size());
        }
        catch (const std::exception &error)
        {
            LOG_WARN << "Chain host failed " << host << ": " << error.what();
        }
    }
    throw ChainUnavailable();
}

drogon::Task<ChainResult> ChainClient::call(Network network, ChainCall call)
{
    std::vector<ChainCall> calls;
    calls.push_back(std::move(call));
    auto results = co_await callAll(network, std::move(calls));
    co_return results[0];
}
}
