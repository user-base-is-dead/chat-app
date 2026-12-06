#pragma once

#include <string>

#include <drogon/HttpRequest.h>
#include <drogon/utils/coroutine.h>
#include <json/value.h>

namespace features::buysell::wallet
{
struct RelayerStatus
{
    bool ready = false;
    std::string collector;
};

struct RelayerReply
{
    bool reached = false;
    std::string hash;
    std::string code;
    std::string message;
};

class RelayerClient
{
  public:
    drogon::Task<RelayerStatus> status();
    drogon::Task<RelayerReply> send(Json::Value body);
    drogon::Task<RelayerReply> swap(Json::Value body);
    drogon::Task<RelayerReply> sentHash(std::string opHash);

  private:
    drogon::Task<RelayerReply> request(drogon::HttpMethod method, std::string path, std::string body, Json::Value *reply);
};
}
