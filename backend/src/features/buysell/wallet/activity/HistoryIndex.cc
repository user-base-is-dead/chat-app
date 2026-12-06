#include "features/buysell/wallet/activity/HistoryIndex.h"

#include <algorithm>
#include <cstdlib>
#include <cctype>
#include <ctime>
#include <map>
#include <mutex>
#include <sstream>
#include <vector>

#include <drogon/HttpClient.h>
#include <drogon/drogon.h>
#include <drogon/utils/Utilities.h>
#include <json/reader.h>
#include <sodium.h>
#include <trantor/utils/crypto/sha3.h>

#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/others/ChainHttp.h"

namespace features::buysell::wallet
{
namespace
{
const std::string kHost = "https://tws.trustwallet.com";
const std::string kPath = "/v1/txhub/txs";
constexpr double kTimeout = 20.0;
constexpr int64_t kGapMs = 1100;

const std::map<int, std::string> kChains = {
    {1, "ethereum"},          {42161, "arbitrum"},       {10, "optimism"},         {137, "polygon"},
    {56, "smartchain"},       {43114, "avalanchec"},      {8453, "base"},           {250, "fantom"},
    {59144, "linea"},         {534352, "scroll"},        {324, "zksync"},          {146, "sonic"},
    {42220, "celo"},          {1313161554, "aurora"},    {1000005010, "solana"},   {1000000000, "bitcoin"},
    {1000000020, "litecoin"}, {1000000030, "doge"},  {1000001950, "tron"},     {1100000001, "cosmos"},
    {1000006370, "aptos"},     {1000006070, "ton"},      {1000007840, "sui"}};

const std::map<std::string, int> kStartYear = {
    {"bitcoin", 2009}, {"litecoin", 2011}, {"doge", 2013}, {"ethereum", 2015}, {"tron", 2018}, {"cosmos", 2019},
    {"ton", 2019},     {"fantom", 2019},   {"aptos", 2022},    {"sui", 2023},      {"base", 2023}, {"linea", 2023},
    {"scroll", 2023},  {"zksync", 2023},   {"sonic", 2024},    {"arbitrum", 2021}, {"optimism", 2021}};

std::mutex mutex;
int64_t nextSlot = 0;

std::string envText(const char *name)
{
    const auto *value = std::getenv(name);
    return value ? std::string(value) : std::string();
}

std::string isoOf(int64_t ms)
{
    const std::time_t seconds = ms / 1000;
    std::tm parts{};
    gmtime_s(&parts, &seconds);
    char text[32];
    std::strftime(text, sizeof(text), "%Y-%m-%dT%H:%M:%SZ", &parts);
    return text;
}

std::string httpDate()
{
    const std::time_t now = std::time(nullptr);
    std::tm parts{};
    gmtime_s(&parts, &now);
    char text[40];
    std::strftime(text, sizeof(text), "%a, %d %b %Y %H:%M:%S GMT", &parts);
    return text;
}

std::string randomNonce()
{
    unsigned char bytes[16];
    randombytes_buf(bytes, sizeof(bytes));
    bytes[6] = static_cast<unsigned char>((bytes[6] & 0x0f) | 0x40);
    bytes[8] = static_cast<unsigned char>((bytes[8] & 0x3f) | 0x80);
    static const char *digits = "0123456789abcdef";
    std::string text;
    for (int i = 0; i < 16; ++i)
    {
        if (i == 4 || i == 6 || i == 8 || i == 10)
            text += '-';
        text += digits[bytes[i] >> 4];
        text += digits[bytes[i] & 0x0f];
    }
    return text;
}

std::string signature(const std::string &secret, const std::string &plaintext)
{
    crypto_auth_hmacsha256_state state;
    unsigned char out[crypto_auth_hmacsha256_BYTES];
    crypto_auth_hmacsha256_init(&state, reinterpret_cast<const unsigned char *>(secret.data()), secret.size());
    crypto_auth_hmacsha256_update(&state, reinterpret_cast<const unsigned char *>(plaintext.data()), plaintext.size());
    crypto_auth_hmacsha256_final(&state, out);
    return drogon::utils::base64Encode(out, sizeof(out));
}

drogon::Task<> waitTurn()
{
    int64_t wait = 0;
    {
        std::lock_guard lock(mutex);
        const auto now = nowMs();
        const auto start = std::max(nextSlot, now);
        nextSlot = start + kGapMs;
        wait = start - now;
    }
    if (wait > 0)
        co_await drogon::sleepCoro(drogon::app().getLoop(), wait / 1000.0);
}
}

int64_t historyIndexStart(const Network &network)
{
    const auto found = kStartYear.find(historyIndexChain(network));
    const int year = found == kStartYear.end() ? 2020 : found->second;
    std::tm parts{};
    parts.tm_year = year - 1900;
    parts.tm_mday = 1;
    return static_cast<int64_t>(_mkgmtime(&parts)) * 1000;
}

std::string checksumAddress(const std::string &address)
{
    std::string lower;
    for (const char c : address.substr(address.rfind("0x", 0) == 0 ? 2 : 0))
        lower += static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    if (lower.size() != 40)
        return address;
    sha3_ctx_t context;
    trantor_sha3_init(&context, 32);
    trantor_sha3_update(&context, lower.data(), lower.size());
    context.st.b[context.pt] ^= 0x01;
    context.st.b[context.rsiz - 1] ^= 0x80;
    trantor_sha3_keccakf(context.st.q);
    std::string result = "0x";
    for (size_t i = 0; i < lower.size(); ++i)
    {
        const auto byte = context.st.b[i / 2];
        const auto nibble = i % 2 == 0 ? byte >> 4 : byte & 0x0f;
        result += nibble >= 8 ? static_cast<char>(std::toupper(static_cast<unsigned char>(lower[i]))) : lower[i];
    }
    return result;
}

bool historyIndexReady()
{
    return !envText("CIVENTH_HISTORY_TW_ACCESS_ID").empty() && !envText("CIVENTH_HISTORY_TW_HMAC_SECRET").empty();
}

std::string historyIndexChain(const Network &network)
{
    if (network.testnet)
        return {};
    const auto found = kChains.find(network.chainId);
    return found == kChains.end() ? std::string() : found->second;
}

drogon::Task<IndexReply> historyIndexPage(const Network &network, std::string address, int64_t fromMs, int64_t toMs,
                                          std::string nextToken, int limit)
{
    const auto chain = historyIndexChain(network);
    const auto accessId = envText("CIVENTH_HISTORY_TW_ACCESS_ID");
    const auto secret = envText("CIVENTH_HISTORY_TW_HMAC_SECRET");
    if (chain.empty() || accessId.empty() || secret.empty())
        throw ChainUnavailable();

    if (network.kind == "evm")
        address = checksumAddress(address);
    std::vector<std::pair<std::string, std::string>> params{
        {"address", address}, {"chain", chain}, {"from", isoOf(fromMs)}, {"limit", std::to_string(limit)}, {"to", isoOf(toMs)}};
    if (!nextToken.empty())
        params.emplace_back("next_token", nextToken);
    std::sort(params.begin(), params.end());
    std::string query;
    for (const auto &[key, value] : params)
        query += (query.empty() ? "" : "&") + key + "=" + drogon::utils::urlEncodeComponent(value);

    co_await waitTurn();
    const auto nonce = randomNonce();
    const auto date = httpDate();
    const auto plaintext = "GET;" + kPath + ";" + query + ";" + accessId + ";" + nonce + ";" + date;

    auto request = drogon::HttpRequest::newHttpRequest();
    request->setMethod(drogon::Get);
    request->setPathEncode(false);
    request->setPath(kPath + "?" + query);
    request->addHeader("accept", "application/json");
    request->addHeader("user-agent", "civenth-wallet");
    request->addHeader("X-TW-CREDENTIAL", accessId);
    request->addHeader("X-TW-NONCE", nonce);
    request->addHeader("X-TW-DATE", date);
    request->addHeader("Authorization", "HMAC-SHA256 Signature=" + signature(secret, plaintext));

    int status = 0;
    std::string text;
    try
    {
        const auto response = co_await drogon::HttpClient::newHttpClient(kHost)->sendRequestCoro(request, kTimeout);
        status = static_cast<int>(response->getStatusCode());
        text = std::string(response->body());
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "History index failed for " << network.name << ": " << error.what();
        throw ChainUnavailable();
    }
    Json::Value reply;
    Json::CharReaderBuilder builder;
    std::istringstream stream(text);
    std::string errors;
    if (status != 200 || !Json::parseFromStream(builder, stream, &reply, &errors) || !reply["data"].isArray())
    {
        LOG_WARN << "History index answered " << status << " for " << network.name << ": " << text.substr(0, 200);
        throw ChainUnavailable();
    }
    co_return IndexReply{reply["data"], reply["meta"]["next_token"].isString() ? reply["meta"]["next_token"].asString() : ""};
}
}
