#pragma once

#include <string>

#include <drogon/utils/coroutine.h>

namespace features::buysell::wallet
{
class LogoService
{
  public:
    drogon::Task<std::string> image(std::string tokenId);
};
}
