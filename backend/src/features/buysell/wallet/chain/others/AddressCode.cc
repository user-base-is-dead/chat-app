#include "features/buysell/wallet/chain/others/AddressCode.h"

#include <algorithm>
#include <cstdint>
#include <regex>

#include <sodium.h>

#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
namespace
{
const std::string kBitcoinAlphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const std::string kRippleAlphabet = "rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz";
const std::string kUrlAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

std::string checksum(const std::string &bytes)
{
    unsigned char first[crypto_hash_sha256_BYTES];
    unsigned char second[crypto_hash_sha256_BYTES];
    crypto_hash_sha256(first, reinterpret_cast<const unsigned char *>(bytes.data()), bytes.size());
    crypto_hash_sha256(second, first, sizeof(first));
    return std::string(reinterpret_cast<char *>(second), 4);
}

std::string checkedBytes(const std::string &text, const std::string &alphabet)
{
    const auto bytes = base58Bytes(text, alphabet);
    if (bytes.size() < 5)
        return "";
    const auto body = bytes.substr(0, bytes.size() - 4);
    return checksum(body) == bytes.substr(bytes.size() - 4) ? body : "";
}

std::string hexText(const std::string &bytes)
{
    static const char *digits = "0123456789abcdef";
    std::string text;
    for (const unsigned char byte : bytes)
    {
        text += digits[byte >> 4];
        text += digits[byte & 15];
    }
    return text;
}

unsigned byteAt(const std::string &bytes, size_t index)
{
    return static_cast<unsigned char>(bytes[index]);
}
}

std::string base58Bytes(const std::string &text, const std::string &alphabet)
{
    if (text.empty() || text.size() > 100)
        return "";
    std::string bytes;
    for (const char letter : text)
    {
        const auto digit = alphabet.find(letter);
        if (digit == std::string::npos)
            return "";
        int carry = static_cast<int>(digit);
        for (auto &byte : bytes)
        {
            carry += 58 * static_cast<unsigned char>(byte);
            byte = static_cast<char>(carry & 255);
            carry >>= 8;
        }
        while (carry > 0)
        {
            bytes += static_cast<char>(carry & 255);
            carry >>= 8;
        }
    }
    for (size_t i = 0; i < text.size() && text[i] == alphabet[0]; ++i)
        bytes += '\0';
    std::reverse(bytes.begin(), bytes.end());
    return bytes;
}

std::string base58Text(const std::string &bytes)
{
    std::string digits;
    for (size_t i = 0; i < bytes.size(); ++i)
    {
        unsigned carry = byteAt(bytes, i);
        for (auto &digit : digits)
        {
            carry += 256u * static_cast<unsigned char>(digit);
            digit = static_cast<char>(carry % 58);
            carry /= 58;
        }
        while (carry > 0)
        {
            digits += static_cast<char>(carry % 58);
            carry /= 58;
        }
    }
    for (size_t i = 0; i < bytes.size() && bytes[i] == '\0'; ++i)
        digits += '\0';
    std::string text;
    for (auto it = digits.rbegin(); it != digits.rend(); ++it)
        text += kBitcoinAlphabet[static_cast<size_t>(*it)];
    return text;
}

bool isTronAddress(const std::string &value)
{
    const auto bytes = checkedBytes(value, kBitcoinAlphabet);
    return bytes.size() == 21 && byteAt(bytes, 0) == 0x41;
}

std::string tronWord(const std::string &address)
{
    return std::string(24, '0') + hexText(checkedBytes(address, kBitcoinAlphabet).substr(1));
}

std::string tronFromHex(const std::string &hex)
{
    if (hex.size() != 42 || hex.find_first_not_of("0123456789abcdefABCDEF") != std::string::npos)
        return "";
    std::string bytes;
    for (size_t i = 0; i < hex.size(); i += 2)
        bytes += static_cast<char>(std::stoi(hex.substr(i, 2), nullptr, 16));
    return base58Text(bytes + checksum(bytes));
}

bool isRippleAddress(const std::string &value)
{
    const auto bytes = checkedBytes(value, kRippleAlphabet);
    return bytes.size() == 21 && byteAt(bytes, 0) == 0;
}

bool isSolanaAddress(const std::string &value)
{
    return value.size() >= 32 && value.size() <= 44 && base58Bytes(value, kBitcoinAlphabet).size() == 32;
}

std::string tonRaw(const std::string &value)
{
    if (value.size() >= 66 && (value.rfind("0:", 0) == 0 || value.rfind("-1:", 0) == 0))
        return lowerText(value);
    if (value.size() != 48)
        return "";
    std::string bytes;
    uint32_t buffer = 0;
    int bits = 0;
    for (char letter : value)
    {
        letter = letter == '+' ? '-' : letter == '/' ? '_' : letter;
        const auto digit = kUrlAlphabet.find(letter);
        if (digit == std::string::npos)
            return "";
        buffer = (buffer << 6) | static_cast<uint32_t>(digit);
        bits += 6;
        if (bits >= 8)
        {
            bits -= 8;
            bytes += static_cast<char>((buffer >> bits) & 255);
        }
    }
    unsigned crc = 0;
    for (size_t i = 0; i < 34; ++i)
    {
        crc ^= byteAt(bytes, i) << 8;
        for (int bit = 0; bit < 8; ++bit)
            crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
    }
    if (crc != ((byteAt(bytes, 34) << 8) | byteAt(bytes, 35)))
        return "";
    const int workchain = static_cast<signed char>(bytes[1]);
    if (workchain != 0 && workchain != -1)
        return "";
    return std::to_string(workchain) + ":" + hexText(bytes.substr(2, 32));
}

bool isCoinAddress(int chainId, const std::string &value)
{
    const auto *network = findNetwork(chainId);
    if (!network)
        return false;
    if (network->kind == "evm")
        return isAddress(value);
    if (network->kind == "tron")
        return isTronAddress(value);
    if (network->kind == "ripple")
        return isRippleAddress(value);
    if (network->kind == "solana")
        return isSolanaAddress(value);
    if (network->kind == "ton")
        return value.size() == 48 && !tonRaw(value).empty();
    if (network->kind == "cosmos")
    {
        const auto start = network->more["prefix"].asString() + "1";
        return value.rfind(start, 0) == 0 && value.size() >= start.size() + 38 && value.size() <= start.size() + 64 &&
               value.find_first_not_of("023456789acdefghjklmnpqrstuvwxyz", start.size()) == std::string::npos;
    }
    if (network->kind == "stellar")
        return std::regex_match(value, std::regex("^G[A-Z2-7]{55}$"));
    if (network->kind == "algorand")
        return std::regex_match(value, std::regex("^[A-Z2-7]{58}$"));
    if (network->kind == "aptos" || network->kind == "sui")
        return std::regex_match(value, std::regex("^0x[0-9a-fA-F]{60,64}$"));
    if (network->kind == "near")
        return std::regex_match(value, std::regex("^[a-z0-9][a-z0-9._-]{1,63}$"));
    if (network->native == "BCH")
        return std::regex_match(value, std::regex("^(bitcoincash:)?[qp][02-9ac-hj-np-z]{41}$")) || checkedBytes(value, kBitcoinAlphabet).size() == 21;
    static const std::regex segwit("^(bc1|tb1|ltc1|tltc1)[02-9ac-hj-np-z]{20,80}$");
    return std::regex_match(value, segwit) || checkedBytes(value, kBitcoinAlphabet).size() == 21;
}
}
