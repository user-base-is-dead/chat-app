import { askSwap, sendTransfer } from '../api/wallets'
import { coinOf } from './coins'
import { addressOn } from './networks'
import { prepareOther, signOther } from './others/transfer'
import { deriveAddresses } from './others/signer'
import { submit } from './submission'

const UNITS = 8
const ROOM = 120
const chains = { 1: 'ETH', 56: 'BSC', 43114: 'AVAX', 1000001950: 'TRON', 1000000000: 'BTC', 1000000020: 'LTC', 1000000030: 'DOGE', 1000001440: 'XRP', 1000005010: 'SOL', 1100000001: 'GAIA' }

function scaled(amount, from, to) {
    return from > to ? amount / 10n ** BigInt(from - to) : amount * 10n ** BigInt(to - from)
}

function assetOf(chainId, symbol) {
    const { contract } = coinOf(chainId, symbol)
    return `${chains[chainId]}.${symbol}${contract ? `-${contract}` : ''}`.toUpperCase()
}

function memoFor({ wallet, to, least }) {
    const { decimals } = coinOf(to.network.chainId, to.symbol)
    return `=:${assetOf(to.network.chainId, to.symbol)}:${addressOn(wallet, to.network)}:${scaled(least, decimals, UNITS)}`
}

export async function quoteThor({ wallet, from, to, amount, slippage }) {
    const reply = await askSwap(wallet.id, 'thor', { chainId: from.network.chainId, toChainId: to.network.chainId, from: from.symbol, to: to.symbol, amount: amount.toString() })
    const { decimals } = coinOf(to.network.chainId, to.symbol)
    const amountOut = scaled(BigInt(reply.amountOut), UNITS, decimals)
    const least = (amountOut * BigInt(10000 - slippage)) / 10000n
    if (least <= 0n) throw new Error('This amount is too small for this route')
    return { ...reply, amountOut, least, allowance: 0n }
}

async function prepare({ wallet, from, to, coins, amount, quote }) {
    if (quote.expiry < Math.floor(Date.now() / 1000) + ROOM) throw new Error('The price is too old. Try again.')
    return prepareOther({ wallet, network: from.network, symbol: from.symbol, coins, recipient: quote.vault, amount, all: false, memo: memoFor({ wallet, to, least: quote.least }) })
}

export async function previewThor(order) {
    const prepared = await prepare(order)
    return { permission: 0n, count: 0, action: prepared.fee, total: prepared.fee }
}

export async function runThor({ wallet, from, to, coins, amount, quote, fees, phrase, onStep, ensureActive }) {
    const ends = [from.network, ...(to.network.kind === 'evm' ? [] : [to.network])]
    const own = await deriveAddresses(phrase, ends)
    if (ends.some((network) => own[network.chainId] !== addressOn(wallet, network))) throw new Error('This address does not belong to this wallet')
    onStep('Checking the route…')
    const fresh = await quoteThor({ wallet, from, to, amount, slippage: 0 })
    if (fresh.amountOut < quote.least) throw new Error('The price changed too much. Try again.')
    const prepared = await prepare({ wallet, from, to, coins, amount, quote: { ...fresh, least: quote.least } })
    if (prepared.fee > (fees.total * 5n) / 4n) throw new Error('The network fee went up. Check the fee again.')
    ensureActive()
    onStep('Sending…')
    const signed = await signOther(prepared, phrase)
    const payload = { ...signed, type: 'bridge', route: 'thor', toAsset: to.symbol, toChainId: to.network.chainId, toAmount: fresh.amountOut.toString() }
    await submit({ walletId: wallet.id, hash: signed.hash, type: 'bridge', ensureActive, send: () => sendTransfer(wallet.id, payload) })
}
