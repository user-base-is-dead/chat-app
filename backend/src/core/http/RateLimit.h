#pragma once

#include <cstddef>
#include <cstdint>
#include <string>

namespace core::http
{
void takeTurn(const std::string &action, int64_t userId, size_t perMinute);
void takeTurn(const std::string &action, const std::string &key, size_t perMinute);
}
