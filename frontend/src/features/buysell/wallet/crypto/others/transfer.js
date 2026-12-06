import { getOtherQuote } from '../../api/wallets'
import { shortAmount } from '../amounts'
import { coinOf } from '../coins'
import { addressOn, networkOf } from '../networks'
import { nativeShort } from '../transfer'
import { sameAddress } from './addressForms'
import { isValidAddress, planTransfer, signOrder, solanaTokenAddress } from './signer'

const TRON_BYTES = { coin: 275n, token: 350n }
const TRON_MAX_LIMIT = 200000000n
const SOLANA_FEE = 7000n
const TON_FEE = 15000000n
const TON_ATTACHED = 60000000n
const RIPPLE_MAX_FEE = 1000000n
const RIPPLE_LEDGERS = 40
const MAX_RATE = { BTC: 500, LTC: 500, DOGE: 200000, BCH: 200, DASH: 500 }
const COSMOS_GAS = { INJ: 200000, ZETA: 250000, SEI: 250000, LUNC: 250000 }
const COSMOS_NORMAL_GAS = 150000
const COSMOS_MAX_UNITS = 5n
const STELLAR_MAX_FEE = 1000000n
const APTOS_GAS = 20000
const SUI_BUDGET = 5000000n
const NEAR_FEE = 2n * 10n ** 21n
const NEAR_BYTE = 10n ** 19n
const MAX_TAG = 4294967295

export const memoLabels = { cosmos: 'Memo (needed by most exchanges)', stellar: 'Memo (needed by most exchanges)', ripple: 'Destination tag (needed by most exchanges)', ton: 'Comment (needed by most exchanges)' }

function memoError(network, memo) {
    if (network.kind === 'ripple' && memo !== '' && !(/^\d{1,10}$/.test(memo) && Number(memo) <= MAX_TAG)) return 'The destination tag must be a number'
    if (network.kind === 'stellar' && new TextEncoder().encode(memo).length > 28) return 'The memo is too long'
    if (network.kind === 'cosmos' && memo.length > 100) return 'The memo is too long'
    if (network.kind === 'ton' && new TextEncoder().encode(memo).length > 100) return 'The comment is too long'
    return ''
}

function gasCost(price, gas) {
    const [whole, part = ''] = String(price).split('.')
    const base = 10n ** BigInt(part.length)
    return (BigInt(whole + part) * BigInt(gas) + base - 1n) / base
}

function needFee(network, have, need) {
    if (have < need) throw nativeShort(`Not enough ${network.native} for the network fee. This transfer needs up to ${shortAmount(need, coinOf(network.chainId, network.native).decimals)} ${network.native}.`, network, need)
}

const prepare = {
    async tron({ quote, network, coin, coins, amount, all, memo }) {
        const price = BigInt(quote.bandwidthPrice)
        const bytes = (coin.contract ? TRON_BYTES.token : TRON_BYTES.coin) + (memo ? BigInt(memo.length) + 4n : 0n)
        let fee = BigInt(quote.bandwidth) >= bytes ? 0n : bytes * price
        let feeLimit = 0n
        if (coin.contract) {
            const energyCost = (BigInt(quote.energy) * BigInt(quote.energyPrice) * 12n) / 10n
            const spare = BigInt(quote.spareEnergy) * BigInt(quote.energyPrice)
            feeLimit = energyCost > 1000000n ? energyCost : 1000000n
            if (feeLimit > TRON_MAX_LIMIT) throw new Error('The network fee is too high right now')
            fee += energyCost > spare ? energyCost - spare : 0n
        } else if (quote.newAccountFee > 0) {
            fee = BigInt(quote.newAccountFee)
        }
        if (memo) fee += BigInt(quote.memoFee)
        const value = all && !coin.contract ? coins[network.native] - fee : amount
        needFee(network, coins[network.native], coin.contract ? fee : value + fee)
        return { value, fee, order: { block: quote.block, feeLimit: feeLimit.toString() } }
    },

    async utxo({ quote, network, from, recipient, amount, all }) {
        if (quote.feeRate > MAX_RATE[network.native]) throw new Error('The network fee is too high right now')
        const order = { utxos: quote.utxos, feeRate: quote.feeRate }
        const plan = await planTransfer({ network, from, recipient, amount: amount.toString(), all, ...order })
        const value = BigInt(plan.amount)
        if (value <= 0n || (!all && value !== amount)) throw new Error(`Not enough ${network.native} for this transfer and its network fee`)
        return { value, fee: BigInt(plan.fee), order }
    },

    async solana({ quote, network, coin, coins, recipient, amount, all }) {
        const rent = BigInt(quote.rent)
        if (!coin.contract) {
            const value = all ? coins[network.native] - SOLANA_FEE : amount
            needFee(network, coins[network.native], value + SOLANA_FEE)
            const left = coins[network.native] - value - SOLANA_FEE
            if (quote.newAccount && value < rent) throw new Error(`The first transfer to a new address must be at least ${shortAmount(rent, 9)} SOL`)
            if (left > 0n && left < rent) throw new Error(`Keep at least ${shortAmount(rent, 9)} SOL in this wallet, or send all of it with Max`)
            return { value, fee: SOLANA_FEE, order: { blockhash: quote.blockhash, tokenAccounts: [] } }
        }
        const own = quote.ownAccounts.find((item) => BigInt(item.amount) >= amount)
        if (!own) throw new Error(`Not enough ${coin.symbol}`)
        const target = await solanaTokenAddress(recipient, coin.contract)
        const fee = SOLANA_FEE + (quote.tokenAccounts.includes(target) ? 0n : BigInt(quote.tokenRent))
        needFee(network, coins[network.native], fee + rent)
        return { value: amount, fee, order: { blockhash: quote.blockhash, tokenAccounts: quote.tokenAccounts, senderAccount: own.address } }
    },

    async ripple({ quote, network, coins, amount, all, memo }) {
        const fee = BigInt(quote.fee)
        const reserve = BigInt(quote.reserve)
        if (fee > RIPPLE_MAX_FEE) throw new Error('The network fee is too high right now')
        if (quote.needsTag && memo === '') throw new Error('This address needs a destination tag')
        const value = all ? coins[network.native] - fee - reserve : amount
        if (value <= 0n || coins[network.native] < value + fee + reserve) throw new Error(`XRP Ledger keeps ${shortAmount(reserve, 6)} XRP in every wallet. Not enough XRP above that.`)
        if (value < BigInt(quote.newAccount)) throw new Error(`The first transfer to a new address must be at least ${shortAmount(BigInt(quote.newAccount), 6)} XRP`)
        return { value, fee, order: { fee: quote.fee, sequence: quote.sequence, lastLedger: quote.ledger + RIPPLE_LEDGERS } }
    },

    async ton({ quote, network, coin, coins, amount, all }) {
        const fee = coin.contract ? TON_ATTACHED + TON_FEE : TON_FEE
        const value = all && !coin.contract ? coins[network.native] - fee : amount
        if (value <= 0n) throw nativeShort(`Not enough ${network.native} for the network fee`, network, fee)
        needFee(network, coins[network.native], coin.contract ? fee : value + fee)
        const order = { seqno: quote.seqno, active: quote.active, jettonWallet: quote.jettonWallet, attached: TON_ATTACHED.toString() }
        return { value, fee, order }
    },
}

function spendable(network, have, fee, kept) {
    const value = have - fee - kept
    if (value <= 0n) throw nativeShort(`Not enough ${network.native} for the network fee`, network, fee)
    return value
}

function needAll(network, have, value, fee, kept = 0n) {
    if (have >= value + fee + kept) return
    const unit = coinOf(network.chainId, network.native).decimals
    if (kept > 0n) throw new Error(`${network.name} keeps ${shortAmount(kept, unit)} ${network.native} in every wallet. Not enough ${network.native} above that.`)
    needFee(network, have, value + fee)
}

Object.assign(prepare, {
    async cosmos({ quote, network, coins, amount, all }) {
        const { gasPrice, decimals } = networkOf(network.chainId).extra
        const gas = COSMOS_GAS[network.native] ?? COSMOS_NORMAL_GAS
        const fee = gasCost(gasPrice, gas)
        if (fee > COSMOS_MAX_UNITS * 10n ** BigInt(decimals) && network.native !== 'LUNC') throw new Error('The network fee is too high right now')
        const value = all ? spendable(network, coins[network.native], fee, 0n) : amount
        needAll(network, coins[network.native], value, fee)
        return { value, fee, order: { gas, fee: fee.toString(), accountNumber: quote.accountNumber, sequence: quote.sequence } }
    },

    async stellar({ quote, network, coins, amount, all, memo }) {
        const fee = BigInt(quote.fee)
        const reserve = BigInt(quote.reserve)
        if (fee > STELLAR_MAX_FEE) throw new Error('The network fee is too high right now')
        if (quote.needsMemo && memo === '') throw new Error('This address needs a memo')
        const value = all ? spendable(network, coins[network.native], fee, reserve) : amount
        needAll(network, coins[network.native], value, fee, reserve)
        if (quote.newAccount && value < BigInt(quote.minimum)) throw new Error(`The first transfer to a new address must be at least ${shortAmount(BigInt(quote.minimum), 7)} XLM`)
        return { value, fee, order: { fee: quote.fee, sequence: (BigInt(quote.sequence) + 1n).toString(), newAccount: quote.newAccount } }
    },

    async aptos({ quote, network, coins, amount, all }) {
        const fee = BigInt(APTOS_GAS) * BigInt(quote.gasPrice)
        if (quote.gasPrice > 5000) throw new Error('The network fee is too high right now')
        const value = all ? spendable(network, coins[network.native], fee, 0n) : amount
        needAll(network, coins[network.native], value, fee)
        return { value, fee, order: { sequence: quote.sequence, gasPrice: quote.gasPrice, maxGas: APTOS_GAS, chain: quote.network } }
    },

    async sui({ quote, network, amount, all }) {
        const total = quote.coins.reduce((sum, coin) => sum + BigInt(coin.amount), 0n)
        const value = all ? spendable(network, total, SUI_BUDGET, 0n) : amount
        needAll(network, total, value, SUI_BUDGET)
        return { value, fee: SUI_BUDGET, order: { coins: quote.coins, gasPrice: quote.gasPrice, budget: SUI_BUDGET.toString() } }
    },

    async near({ quote, network, coins, amount, all }) {
        const kept = BigInt(quote.storage) * NEAR_BYTE
        const value = all ? spendable(network, coins[network.native], NEAR_FEE, kept) : amount
        needAll(network, coins[network.native], value, NEAR_FEE, kept)
        return { value, fee: NEAR_FEE, order: { keys: quote.keys, blockHash: quote.blockHash } }
    },

    async algorand({ quote, network, coins, amount, all }) {
        const fee = BigInt(quote.fee)
        const reserve = BigInt(quote.reserve)
        const value = all ? spendable(network, coins[network.native], fee, reserve) : amount
        needAll(network, coins[network.native], value, fee, reserve)
        if (quote.newAccount && value < 100000n) throw new Error('The first transfer to a new address must be at least 0.1 ALGO')
        return { value, fee, order: { fee: quote.fee, round: quote.round, genesisId: quote.genesisId, genesisHash: quote.genesisHash } }
    },
})

export async function prepareOther({ wallet, network, symbol, coins, recipient, amount, all, memo }) {
    const from = addressOn(wallet, network)
    const coin = coinOf(network.chainId, symbol)
    const wrongMemo = memoError(network, memo)
    if (wrongMemo) throw new Error(wrongMemo)
    if (!await isValidAddress(recipient, network)) throw new Error(`Enter a valid ${network.name} address`)
    if (sameAddress(recipient, from, network)) throw new Error('This is the same wallet')
    if (coin.contract && sameAddress(recipient, coin.contract, network)) throw new Error('This is a coin contract, not a wallet')
    const quote = await getOtherQuote(wallet.id, network.chainId, symbol, recipient, amount)
    const { value, fee, order } = await prepare[network.kind]({ quote, network, coin, coins, from, recipient, amount, all, memo })
    if (value <= 0n) throw nativeShort(`Not enough ${network.native} for the network fee`, network, fee)
    return {
        other: true,
        readyAt: Date.now(),
        network,
        symbol,
        decimals: coin.decimals,
        recipient,
        amount: value,
        fee,
        memo,
        order: {
            ...order,
            network,
            from,
            recipient,
            contract: coin.contract,
            decimals: coin.decimals,
            amount: value.toString(),
            all: Boolean(all) && !coin.contract,
            memo,
        },
    }
}

export async function signOther(prepared, phrase) {
    const { raw, hash } = await signOrder(phrase, prepared.order)
    return {
        rawTransaction: raw,
        hash,
        chainId: prepared.network.chainId,
        asset: prepared.symbol,
        recipient: prepared.recipient,
        amount: prepared.amount.toString(),
        networkFee: prepared.fee.toString(),
        memo: prepared.memo,
        nonce: 0,
    }
}
