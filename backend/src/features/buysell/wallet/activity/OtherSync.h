#pragma once

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/vault/WalletRepository.h"

namespace features::buysell::wallet
{
void syncOthers(const Wallet &wallet);
}
