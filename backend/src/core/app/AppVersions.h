#pragma once

#include <functional>
#include <optional>
#include <string>

#include <json/value.h>

namespace core::app
{
void startVersionWatch();
void onVersionChange(std::function<void(const std::string &platform)> listener);
bool allowed(const std::string &platform, const std::string &version);
std::optional<Json::Value> versionInfo(const std::string &platform);
}
