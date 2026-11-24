#include "features/buysell/wallet/chain/Encoding.h"

#include <chrono>

namespace features::buysell::wallet
{
namespace
{
constexpr int64_t kPriceMaxAgeMs = 24LL * 60 * 60 * 1000;
}

bool isHexText(const std::string &value, size_t minSize, size_t maxSize)
{
    return value.size() >= minSize && value.size() <= maxSize && value[0] == '0' && value[1] == 'x' &&
           value.find_first_not_of("0123456789abcdef", 2) == std::string::npos;
}

bool isAmount(const std::string &value)
{
    return !value.empty() && value.size() <= 78 && value.find_first_not_of("0123456789") == std::string::npos;
}

int64_t hexToInt(const Json::Value &value)
{
    if (!value.isString())
        return 0;
    try
    {
        return std::stoll(value.asString(), nullptr, 16);
    }
    catch (const std::exception &)
    {
        return 0;
    }
}

int64_t nowMs()
{
    return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
}

std::string paddedWord(const std::string &hex)
{
    const auto digits = hex.substr(2);
    return std::string(64 - digits.size(), '0') + digits;
}

Json::Value oneParam(const std::string &value)
{
    Json::Value params(Json::arrayValue);
    params.append(value);
    return params;
}

ChainCall operationNonceCall(const std::string &address)
{
    Json::Value call;
    call["to"] = kEntryPoint;
    call["data"] = "0x35567e1a" + paddedWord(address) + std::string(64, '0');
    Json::Value params(Json::arrayValue);
    params.append(call);
    params.append("latest");
    return ChainCall{"eth_call", params};
}

ChainCall priceCall(const std::string &feed)
{
    Json::Value call;
    call["to"] = feed;
    call["data"] = "0xfeaf968c";
    Json::Value params(Json::arrayValue);
    params.append(call);
    params.append("latest");
    return ChainCall{"eth_call", params};
}

int64_t priceFrom(const ChainResult &result)
{
    if (!result.error.empty() || !result.value.isString())
        return 0;
    const auto data = result.value.asString();
    if (data.size() < 2 + 4 * 64)
        return 0;
    const auto word = [&data](size_t index) { return hexToInt(Json::Value("0x" + data.substr(2 + index * 64 + 48, 16))); };
    if (nowMs() - word(3) * 1000 > kPriceMaxAgeMs)
        return 0;
    return word(1);
}

std::optional<unsigned __int128> hexToUnits(const std::string &hex)
{
    if (!isHexText(hex, 3, 66))
        return std::nullopt;
    const auto start = hex.find_first_not_of('0', 2);
    if (start == std::string::npos)
        return static_cast<unsigned __int128>(0);
    if (hex.size() - start > 30)
        return std::nullopt;
    unsigned __int128 value = 0;
    for (size_t i = start; i < hex.size(); ++i)
        value = value * 16 + static_cast<unsigned>(hex[i] <= '9' ? hex[i] - '0' : hex[i] - 'a' + 10);
    return value;
}

std::string unitsToText(unsigned __int128 value)
{
    std::string text;
    do
    {
        text.insert(text.begin(), static_cast<char>('0' + static_cast<int>(value % 10)));
        value /= 10;
    } while (value > 0);
    return text;
}
}
