#pragma once

#include <string>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

namespace features::buysell::wallet
{
struct HttpReply
{
    int status = 0;
    std::string text;
    Json::Value json;
};

class ChainHttp
{
  public:
    drogon::Task<HttpReply> get(std::string base, std::string path);
    drogon::Task<HttpReply> post(std::string base, std::string path, std::string body, std::string type = "application/json",
                                 bool returnHttpErrors = false);
    drogon::Task<Json::Value> getJson(std::string base, std::string path, std::string apiKey = "");
    drogon::Task<Json::Value> postJson(std::string base, std::string path, Json::Value body);
};

std::string compactJson(const Json::Value &value);
std::string queryValue(const std::string &value);
std::string numberText(const Json::Value &value);
int64_t numberOf(const Json::Value &value);
unsigned __int128 unitsOf(const std::string &text);
}
