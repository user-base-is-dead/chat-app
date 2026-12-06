#include "features/buysell/wallet/vault/WalletService.h"

#include <sstream>

#include <json/reader.h>
#include <json/writer.h>

#include "core/http/ApiError.h"
#include "core/id/Snowflake.h"
#include "core/text/Text.h"
#include "features/buysell/wallet/chain/Network.h"
#include "features/buysell/wallet/chain/others/AddressCode.h"
#include "features/buysell/wallet/vault/WalletPasswordProof.h"

namespace features::buysell::wallet
{
namespace
{
using core::http::ApiError;
using core::http::stringField;

constexpr size_t kMaxName = 40;
constexpr size_t kMaxNote = 200;
constexpr size_t kMaxWallets = 50;
constexpr size_t kMinLocked = 80;
constexpr size_t kMaxLocked = 1024;

ApiError invalid(const std::string &message)
{
    return ApiError(drogon::k400BadRequest, "invalid_value", message);
}

ApiError walletNotFound()
{
    return ApiError(drogon::k404NotFound, "wallet_not_found", "Wallet not found");
}

std::string cleanName(const Json::Value &body)
{
    auto name = core::text::trim(stringField(body, "name"));
    if (name.empty())
        throw invalid("Wallet name is required");
    if (core::text::characterCount(name) > kMaxName)
        throw invalid("Wallet name can be up to 40 characters");
    return name;
}

std::string cleanNote(const Json::Value &body)
{
    if (!body.isMember("note"))
        return "";
    auto note = core::text::trim(stringField(body, "note"));
    if (core::text::characterCount(note) > kMaxNote)
        throw invalid("Note can be up to 200 characters");
    return note;
}

bool isHex(const std::string &value)
{
    return value.find_first_not_of("0123456789abcdef") == std::string::npos;
}

std::string lockedField(const Json::Value &body, const char *name)
{
    const auto value = stringField(body, name);
    if (value.size() < kMinLocked || value.size() > kMaxLocked || !isHex(value))
        throw invalid(std::string(name) + " is not valid");
    return value;
}

std::string cleanKdf(const Json::Value &kdf)
{
    if (!kdf.isObject() || !kdf["name"].isString() || kdf["name"].asString() != "scrypt" || !kdf["N"].isInt() ||
        !kdf["r"].isInt() || !kdf["p"].isInt() || !kdf["salt"].isString())
        throw invalid("kdf is not valid");
    const auto salt = kdf["salt"].asString();
    if (kdf["N"].asInt() != 131072 || kdf["r"].asInt() != 8 || kdf["p"].asInt() != 1 || salt.size() != 32 || !isHex(salt))
        throw invalid("kdf is not valid");
    Json::Value clean;
    clean["name"] = "scrypt";
    clean["N"] = 131072;
    clean["r"] = 8;
    clean["p"] = 1;
    clean["salt"] = salt;
    Json::StreamWriterBuilder writer;
    writer["indentation"] = "";
    return Json::writeString(writer, clean);
}

std::string cleanProtection(const Json::Value &value)
{
    if (!value.isObject()) throw invalid("Wallet encryption is not valid");
    cleanKdf(value["kdf"]);
    const auto locked = lockedField(value, "lockedKey");
    if (locked.size() != 144) throw invalid("Wallet encryption key is not valid");
    Json::Value clean;
    clean["kdf"] = value["kdf"];
    clean["lockedKey"] = locked;
    Json::StreamWriterBuilder writer;
    writer["indentation"] = "";
    return Json::writeString(writer, clean);
}
}

Json::Value toJson(const Wallet &wallet)
{
    Json::Value json;
    json["id"] = std::to_string(wallet.id);
    json["name"] = wallet.name;
    json["note"] = wallet.note;
    json["address"] = wallet.address;
    json["addresses"] = Json::Value(Json::objectValue);
    for (const auto &[chainId, address] : wallet.addresses)
        json["addresses"][std::to_string(chainId)] = address;
    json["createdAt"] = static_cast<Json::Int64>(wallet.createdAt);
    json["deletedAt"] = wallet.deletedAt ? Json::Value(static_cast<Json::Int64>(wallet.deletedAt)) : Json::Value();
    return json;
}

drogon::Task<Json::Value> WalletService::overview(int64_t userId)
{
    Json::Value reply;
    reply["networks"] = Json::Value(Json::arrayValue);
    for (const auto &network : networks())
        reply["networks"].append(toJson(network));
    reply["keyring"] = Json::Value();
    const auto keyring = co_await wallets_.keyring(userId);
    if (keyring)
    {
        Json::Value kdf;
        Json::CharReaderBuilder builder;
        std::istringstream stream(keyring->kdf);
        std::string errors;
        Json::parseFromStream(builder, stream, &kdf, &errors);
        reply["keyring"]["kdf"] = kdf;
        reply["keyring"]["lockedKey"] = keyring->lockedKey;
    }
    reply["wallets"] = Json::Value(Json::arrayValue);
    const auto wallets = co_await wallets_.list(userId);
    for (const auto &wallet : wallets)
        reply["wallets"].append(toJson(wallet));
    co_return reply;
}

drogon::Task<> WalletService::addKeyring(int64_t userId, Json::Value body)
{
    const auto kdf = cleanKdf(body["kdf"]);
    const auto lockedKey = lockedField(body, "lockedKey");
    const bool added = co_await wallets_.addKeyring(userId, kdf, lockedKey);
    if (!added)
        throw ApiError(drogon::k409Conflict, "keyring_exists", "A wallet password is already set");
}

drogon::Task<Wallet> WalletService::create(int64_t userId, Json::Value body)
{
    const auto name = cleanName(body);
    const auto note = cleanNote(body);
    const auto address = stringField(body, "address");
    if (!isAddress(address))
        throw invalid("Address is not valid");
    const auto locked = lockedField(body, "lockedPhrase");
    std::string protection;
    if (body.isMember("keyring")) protection = cleanProtection(body["keyring"]);
    else if (!(co_await wallets_.keyring(userId)))
        throw ApiError(drogon::k409Conflict, "no_keyring", "Set a wallet password first");
    const auto existing = co_await wallets_.list(userId);
    if (existing.size() >= kMaxWallets)
        throw ApiError(drogon::k409Conflict, "too_many_wallets", "You can have up to 50 wallets");
    const auto wallet = co_await wallets_.add(core::id::next(), userId, name, note, address, locked, protection);
    if (!wallet)
        throw ApiError(drogon::k409Conflict, "wallet_exists", "This wallet is already saved");
    co_return *wallet;
}

drogon::Task<Wallet> WalletService::require(int64_t walletId, int64_t userId)
{
    const auto wallet = co_await wallets_.find(walletId, userId);
    if (!wallet)
        throw walletNotFound();
    co_return *wallet;
}

drogon::Task<Wallet> WalletService::addAddresses(int64_t walletId, int64_t userId, Json::Value body)
{
    const auto wallet = co_await require(walletId, userId);
    const auto &list = body["addresses"];
    if (!list.isObject() || list.empty() || list.size() > 40)
        throw invalid("Addresses are not valid");
    for (const auto &network : networks())
    {
        const auto key = std::to_string(network.chainId);
        if (network.kind == "evm" || !list.isMember(key))
            continue;
        if (!list[key].isString() || !isCoinAddress(network.chainId, list[key].asString()))
            throw invalid("The " + network.name + " address is not valid");
        co_await wallets_.addAddress(wallet.id, network.chainId, list[key].asString());
    }
    co_return co_await require(walletId, userId);
}

drogon::Task<std::string> WalletService::lockedPhrase(int64_t walletId, int64_t userId)
{
    const auto locked = co_await wallets_.lockedPhrase(walletId, userId);
    if (!locked)
        throw walletNotFound();
    co_return *locked;
}

drogon::Task<Wallet> WalletService::update(int64_t walletId, int64_t userId, Json::Value body)
{
    if (body.isMember("keyring"))
    {
        const auto wallet = co_await require(walletId, userId);
        if (!body.isMember("expectedKeyring")) throw invalid("Current wallet encryption is required");
        const auto next = cleanProtection(body["keyring"]);
        const auto expected = body["expectedKeyring"].isNull() ? std::string() : cleanProtection(body["expectedKeyring"]);
        const auto locked = lockedField(body, "lockedPhrase");
        const auto expectedPhrase = lockedField(body, "expectedLockedPhrase");
        if (!validPasswordProof(walletId, wallet.address, body))
            throw ApiError(drogon::k403Forbidden, "wallet_proof_required", "Unlock this wallet to change its password");
        if (!(co_await wallets_.changeKeyring(walletId, userId, next, expected, locked, expectedPhrase)))
            throw ApiError(drogon::k409Conflict, "wallet_password_changed", "The wallet password changed on another device. Try again with its current password.");
        co_return wallet;
    }
    const auto name = cleanName(body);
    const auto note = cleanNote(body);
    const auto wallet = co_await wallets_.rename(walletId, userId, name, note);
    if (!wallet)
        throw walletNotFound();
    co_return *wallet;
}

drogon::Task<Json::Value> WalletService::protection(int64_t walletId, int64_t userId)
{
    Json::Value reply;
    const auto protection = co_await wallets_.protection(walletId, userId);
    if (!protection) throw walletNotFound();
    reply["lockedPhrase"] = protection->lockedPhrase;
    auto keyring = protection->keyring;
    reply["legacy"] = !keyring.has_value();
    if (!keyring) keyring = co_await wallets_.keyring(userId);
    if (!keyring) throw invalid("Wallet encryption is unavailable");
    Json::CharReaderBuilder builder;
    std::istringstream stream(keyring->kdf);
    std::string errors;
    if (!Json::parseFromStream(builder, stream, &reply["keyring"]["kdf"], &errors)) throw invalid("Wallet encryption is not valid");
    reply["keyring"]["lockedKey"] = keyring->lockedKey;
    co_return reply;
}

drogon::Task<Wallet> WalletService::setDeleted(int64_t walletId, int64_t userId, bool deleted)
{
    const auto wallet = co_await wallets_.setDeleted(walletId, userId, deleted);
    if (!wallet)
        throw walletNotFound();
    co_return *wallet;
}
}
