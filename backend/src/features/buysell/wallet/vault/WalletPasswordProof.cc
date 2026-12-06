#include "features/buysell/wallet/vault/WalletPasswordProof.h"

#include <algorithm>
#include <array>
#include <memory>
#include <vector>
#include <openssl/ec.h>
#include <openssl/ecdsa.h>
#include <openssl/obj_mac.h>
#include <openssl/sha.h>
#include <trantor/utils/crypto/sha3.h>

namespace features::buysell::wallet
{
namespace
{
std::vector<unsigned char> bytes(const Json::Value &value, size_t length)
{
    if (!value.isString()) return {};
    const auto text = value.asString();
    if (text.size() != length * 2 + 2 || text.substr(0, 2) != "0x" || text.find_first_not_of("0123456789abcdef", 2) != std::string::npos) return {};
    std::vector<unsigned char> result(length);
    for (size_t i = 0; i < length; ++i) result[i] = static_cast<unsigned char>(std::stoul(text.substr(i * 2 + 2, 2), nullptr, 16));
    return result;
}
}

bool validPasswordProof(int64_t walletId, const std::string &address, const Json::Value &body)
{
    const auto publicKey = bytes(body["publicKey"], 65);
    const auto signature = bytes(body["signature"], 65);
    if (publicKey.empty() || signature.empty() || publicKey[0] != 4) return false;
    std::unique_ptr<EC_KEY, decltype(&EC_KEY_free)> key(EC_KEY_new_by_curve_name(NID_secp256k1), EC_KEY_free);
    if (!key) return false;
    const auto *cursor = publicKey.data();
    auto *rawKey = key.get();
    if (!o2i_ECPublicKey(&rawKey, &cursor, publicKey.size()) || EC_KEY_check_key(key.get()) != 1) return false;
    sha3_ctx_t context;
    trantor_sha3_init(&context, 32);
    trantor_sha3_update(&context, publicKey.data() + 1, 64);
    context.st.b[context.pt] ^= 0x01;
    context.st.b[context.rsiz - 1] ^= 0x80;
    trantor_sha3_keccakf(context.st.q);
    constexpr char hex[] = "0123456789abcdef";
    std::string derived = "0x";
    for (size_t i = 12; i < 32; ++i) { derived += hex[context.st.b[i] >> 4]; derived += hex[context.st.b[i] & 15]; }
    auto lower = address;
    std::transform(lower.begin(), lower.end(), lower.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    if (derived != lower) return false;
    const auto &next = body["keyring"];
    const auto &previous = body["expectedKeyring"];
    const std::string message = "Civenth wallet password rotation v1\n" + std::to_string(walletId) + "\n" + lower + "\n" +
        body["expectedLockedPhrase"].asString() + "\n" + body["lockedPhrase"].asString() + "\n" + next["kdf"]["salt"].asString() + "\n" +
        next["lockedKey"].asString() + "\n" + (previous.isNull() ? "" : previous["kdf"]["salt"].asString()) + "\n" + (previous.isNull() ? "" : previous["lockedKey"].asString());
    std::array<unsigned char, SHA256_DIGEST_LENGTH> hash;
    SHA256(reinterpret_cast<const unsigned char *>(message.data()), message.size(), hash.data());
    std::unique_ptr<ECDSA_SIG, decltype(&ECDSA_SIG_free)> proof(ECDSA_SIG_new(), ECDSA_SIG_free);
    if (!proof) return false;
    auto *r = BN_bin2bn(signature.data(), 32, nullptr);
    auto *s = BN_bin2bn(signature.data() + 32, 32, nullptr);
    if (!r || !s || ECDSA_SIG_set0(proof.get(), r, s) != 1) { BN_free(r); BN_free(s); return false; }
    return ECDSA_do_verify(hash.data(), hash.size(), proof.get(), key.get()) == 1;
}
}
