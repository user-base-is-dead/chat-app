#pragma once

#include <string>

#include <drogon/utils/coroutine.h>

namespace core::security
{
constexpr size_t kMinPasswordLength = 8;
constexpr size_t kMaxPasswordLength = 128;

void init();
void validatePassword(const std::string &password);
drogon::Task<std::string> hashPassword(std::string password);
drogon::Task<bool> verifyPassword(std::string hash, std::string password);
const std::string &dummyHash();
}
