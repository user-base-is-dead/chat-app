#include "core/http/RateLimit.h"

#include <chrono>
#include <deque>
#include <mutex>
#include <unordered_map>

#include "core/http/ApiError.h"

namespace core::http
{
namespace
{
constexpr int64_t kWindowMs = 60 * 1000;
constexpr size_t kMaxRemembered = 50000;

std::mutex mutex;
std::unordered_map<std::string, std::deque<int64_t>> turns;

int64_t steadyMs()
{
    return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

void forgetOld(int64_t now)
{
    for (auto it = turns.begin(); it != turns.end();)
        it = it->second.empty() || now - it->second.back() > kWindowMs ? turns.erase(it) : std::next(it);
}
}

void takeTurn(const std::string &action, int64_t userId, size_t perMinute)
{
    std::lock_guard lock(mutex);
    const auto now = steadyMs();
    if (turns.size() > kMaxRemembered)
        forgetOld(now);
    auto &times = turns[action + ":" + std::to_string(userId)];
    while (!times.empty() && now - times.front() > kWindowMs)
        times.pop_front();
    if (times.size() >= perMinute)
        throw ApiError(drogon::k429TooManyRequests, "too_many_requests", "Too many requests. Wait a minute and try again.");
    times.push_back(now);
}
}
