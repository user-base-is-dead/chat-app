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
constexpr int64_t kFullSweepIntervalMs = 1000;
constexpr size_t kMaxRemembered = 50000;

std::mutex mutex;
std::unordered_map<std::string, std::deque<int64_t>> turns;
int64_t lastSweep = 0;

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
    takeTurn(action, std::to_string(userId), perMinute);
}

void takeTurn(const std::string &action, const std::string &key, size_t perMinute)
{
    std::lock_guard lock(mutex);
    const auto now = steadyMs();
    const auto interval = turns.size() >= kMaxRemembered ? kFullSweepIntervalMs : kWindowMs;
    if (turns.size() && now - lastSweep >= interval)
    {
        forgetOld(now);
        lastSweep = now;
    }
    const auto bucket = action + ":" + key;
    auto entry = turns.find(bucket);
    if (entry == turns.end() && turns.size() < kMaxRemembered)
        entry = turns.try_emplace(bucket).first;
    if (entry == turns.end())
        throw ApiError(drogon::k429TooManyRequests, "too_many_requests", "Too many requests. Wait a minute and try again.");
    auto &times = entry->second;
    while (!times.empty() && now - times.front() > kWindowMs)
        times.pop_front();
    if (times.size() >= perMinute)
        throw ApiError(drogon::k429TooManyRequests, "too_many_requests", "Too many requests. Wait a minute and try again.");
    times.push_back(now);
}

bool viaProxy(const drogon::HttpRequestPtr &request)
{
    return request->peerAddr().isLoopbackIp() && !request->getHeader("x-real-ip").empty();
}

std::string clientIp(const drogon::HttpRequestPtr &request)
{
    return viaProxy(request) ? request->getHeader("x-real-ip") : request->peerAddr().toIp();
}
}
