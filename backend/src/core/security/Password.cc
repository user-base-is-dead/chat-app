#include "core/security/Password.h"

#include "core/http/ApiError.h"

#include <algorithm>
#include <cctype>
#include <coroutine>
#include <exception>
#include <functional>
#include <optional>
#include <semaphore>
#include <stdexcept>
#include <unordered_set>

#include <sodium.h>
#include <trantor/utils/ConcurrentTaskQueue.h>

namespace core::security
{
namespace
{
std::string dummy;
std::counting_semaphore<16> passwordSlots(16);

trantor::ConcurrentTaskQueue &workers()
{
    static trantor::ConcurrentTaskQueue queue(4, "password");
    return queue;
}

template <typename T>
class RunOnWorker
{
  public:
    explicit RunOnWorker(std::function<T()> work) : work_(std::move(work))
    {
    }

    bool await_ready() const noexcept
    {
        return false;
    }

    void await_suspend(std::coroutine_handle<> handle)
    {
        if (!passwordSlots.try_acquire())
            throw http::ApiError(drogon::k503ServiceUnavailable, "password_busy", "Please try again in a moment");
        try
        {
            workers().runTaskInQueue([this, handle] {
                try
                {
                    result_ = work_();
                }
                catch (...)
                {
                    error_ = std::current_exception();
                }
                passwordSlots.release();
                handle.resume();
            });
        }
        catch (...)
        {
            passwordSlots.release();
            throw;
        }
    }

    T await_resume()
    {
        if (error_)
            std::rethrow_exception(error_);
        return std::move(*result_);
    }

  private:
    std::function<T()> work_;
    std::optional<T> result_;
    std::exception_ptr error_;
};

const std::unordered_set<std::string> &commonPasswords()
{
    static const std::unordered_set<std::string> list{
        "password", "password1", "password12", "password123", "password1234", "passw0rd", "p@ssword", "p@ssw0rd",
        "12345678", "123456789", "1234567890", "123123123", "11111111", "00000000", "87654321", "12341234",
        "qwertyui", "qwerty123", "qwertyuiop", "asdfghjkl", "zxcvbnm1", "1q2w3e4r", "1qaz2wsx", "qazwsxedc",
        "iloveyou", "sunshine", "princess", "football", "baseball", "superman", "batman12", "pokemon1",
        "trustno1", "letmein1", "welcome1", "welcome123", "admin123", "administrator", "adminadmin", "root1234",
        "abc12345", "abcd1234", "a1b2c3d4", "monkey12", "dragon12", "master12", "shadow12", "jennifer",
        "michael1", "jordan23", "whatever", "computer", "internet", "samsung1", "google12", "facebook",
        "chatapp1", "civenth1", "civenth123", "changeme", "secret12", "nopassword", "mypassword", "test1234"};
    return list;
}

std::string hashNow(const std::string &password)
{
    char out[crypto_pwhash_STRBYTES];
    if (crypto_pwhash_str(out,
                          password.data(),
                          password.size(),
                          crypto_pwhash_OPSLIMIT_INTERACTIVE,
                          crypto_pwhash_MEMLIMIT_INTERACTIVE) != 0)
        throw std::runtime_error("password hashing ran out of memory");
    return out;
}
}

void init()
{
    if (sodium_init() < 0)
        throw std::runtime_error("libsodium failed to initialise");
    dummy = hashNow("miron-dummy-password");
}

void validatePassword(const std::string &password)
{
    if (password.size() < kMinPasswordLength || password.size() > kMaxPasswordLength)
        throw http::ApiError(drogon::k400BadRequest,
                             "invalid_password",
                             "Password must be 8-128 characters");
    std::string folded = password;
    std::transform(folded.begin(), folded.end(), folded.begin(), [](unsigned char letter) {
        return static_cast<char>(std::tolower(letter));
    });
    if (commonPasswords().count(folded) != 0)
        throw http::ApiError(drogon::k400BadRequest,
                             "common_password",
                             "This password is too common. Please choose a stronger one.");
}

drogon::Task<std::string> hashPassword(std::string password)
{
    co_return co_await RunOnWorker<std::string>([password = std::move(password)] { return hashNow(password); });
}

drogon::Task<bool> verifyPassword(std::string hash, std::string password)
{
    co_return co_await RunOnWorker<bool>([hash = std::move(hash), password = std::move(password)] {
        return crypto_pwhash_str_verify(hash.c_str(), password.data(), password.size()) == 0;
    });
}

const std::string &dummyHash()
{
    return dummy;
}
}
