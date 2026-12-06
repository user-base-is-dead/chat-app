import { sha256 } from '@noble/hashes/sha2.js'
import { createBase58check } from '@scure/base'
import { bytesToHex, encodeFunctionData, getAddress, isAddress, pad, parseAbi } from 'viem'
import { mnemonicToAccount } from 'viem/accounts'
import { askSwap } from '../api/wallets'
import { coinOf } from './coins'
import { addressOn } from './networks'
import { deriveAddresses } from './others/signer'
import { allowAmount, permissionCalls, previewFees, signAndSend } from './swap'

const ASSET = 'USDT'
const TRON = 1000001950
const TRON_CODE = 728126428n
const CLOCK_SLACK = 1800
const MAX_WAIT = 6 * 3600
const MAX_EXCLUSIVE = 60
const SMALLEST_SHARE = 75n
const TOLERANCE = 50n
const DEPOSIT_GAS = 300000n
const ARBITRUM_GAS = 1500000n
const base58check = createBase58check(sha256)

const pools = {
    1: '0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5',
    10: '0x6f26Bf09B1C792e3228e5467807a900A503c0281',
    56: '0x4e8E101924eDE233C13e2D8622DC8aED2872d505',
    137: '0x9295ee1d8C5b022Be115A2AD3c30C72E34e7F096',
    8453: '0x09aea4b2242abC8bb4BB78D537A67a245A7bEC64',
    42161: '0xe35e9842fceaCA96570B734083f4a58e8F7C5f2A',
    43114: '0xFE9D541c92E4e90437C7152A00244886dE37a658',
}

const poolAbi = parseAbi([
    'function deposit(bytes32 depositor, bytes32 recipient, bytes32 inputToken, bytes32 outputToken, uint256 inputAmount, uint256 outputAmount, uint256 destinationChainId, bytes32 exclusiveRelayer, uint32 quoteTimestamp, uint32 fillDeadline, uint32 exclusivityParameter, bytes message) payable',
])

function scaled(amount, from, to) {
    return from > to ? amount / 10n ** BigInt(from - to) : amount * 10n ** BigInt(to - from)
}

export function tronWord(address) {
    const bytes = base58check.decode(address)
    if (bytes.length !== 21 || bytes[0] !== 0x41) throw new Error('This Tron address is not valid')
    return pad(bytesToHex(bytes.slice(1)))
}

function wordOf(chainId, address) {
    if (chainId !== TRON) {
        if (!isAddress(address)) throw new Error('This address is not valid')
        return pad(address.toLowerCase())
    }
    return tronWord(address)
}

export function bridgeCoin(chainId) {
    return coinOf(chainId, ASSET)
}

export function costOf(from, to, amount, amountOut) {
    return amount - scaled(amountOut, bridgeCoin(to).decimals, bridgeCoin(from).decimals)
}

export function leastArriving(amountOut) {
    return amountOut - (amountOut * TOLERANCE) / 10000n
}

export async function quoteBridge({ walletId, from, to, amount }) {
    const quote = await askSwap(walletId, 'between', { chainId: from, toChainId: to, amount: amount.toString() })
    const { decimals } = bridgeCoin(to)
    const full = scaled(amount, bridgeCoin(from).decimals, decimals)
    const amountOut = BigInt(quote.amountOut)
    const now = Math.floor(Date.now() / 1000)
    const open = /^0x0{40}$/.test(quote.relayer)
    const sound = amountOut > 0n
        && amountOut <= full
        && Math.abs(now - quote.quotedAt) <= CLOCK_SLACK
        && quote.deadline > now
        && quote.deadline <= now + MAX_WAIT
        && isAddress(quote.relayer)
        && quote.exclusive >= 0
        && quote.exclusive <= MAX_EXCLUSIVE
        && open === (quote.exclusive === 0)
    if (!sound) throw new Error('This price could not be checked. Make sure the date and time on this device are right.')
    if (amountOut * 100n < full * SMALLEST_SHARE) throw new Error('The charge is too high for this amount. Try a bigger amount.')
    return { ...quote, amountOut, allowance: BigInt(quote.allowance) }
}

function depositData({ wallet, from, to, amount, quote }) {
    return encodeFunctionData({
        abi: poolAbi,
        functionName: 'deposit',
        args: [
            wordOf(from.chainId, wallet.address),
            wordOf(to.chainId, addressOn(wallet, to)),
            wordOf(from.chainId, bridgeCoin(from.chainId).contract),
            wordOf(to.chainId, bridgeCoin(to.chainId).contract),
            amount,
            quote.amountOut,
            to.chainId === TRON ? TRON_CODE : BigInt(to.chainId),
            pad(quote.relayer),
            quote.quotedAt,
            quote.deadline,
            quote.exclusive,
            '0x',
        ],
    })
}

export async function previewBridge({ wallet, from, to, coins, amount, quote }) {
    const spender = pools[from.chainId]
    const permissions = permissionCalls({ network: from, symbol: ASSET, contract: getAddress(bridgeCoin(from.chainId).contract), spender, amount, allowance: quote.allowance })
    const call = permissions.length > 0 ? null : { to: spender, value: 0n, data: depositData({ wallet, from, to, amount, quote }) }
    return previewFees({ wallet, network: from, coins, permissions, call, gasLimit: from.chainId === 42161 ? ARBITRUM_GAS : DEPOSIT_GAS, value: 0n })
}

export async function runBridge({ wallet, from, to, coins, amount, shown, fees, phrase, onStep, ensureActive }) {
    const account = mnemonicToAccount(phrase)
    if (account.address !== getAddress(wallet.address)) throw new Error('This wallet does not match its address')
    if (!addressOn(wallet, to)) throw new Error(`This wallet needs an address on ${to.name} first`)
    if (to.chainId === TRON) {
        const own = await deriveAddresses(phrase, [to])
        if (own[to.chainId] !== addressOn(wallet, to)) throw new Error('This Tron address does not belong to this wallet')
    }
    const pool = pools[from.chainId]
    const contract = getAddress(bridgeCoin(from.chainId).contract)
    const record = { asset: ASSET }
    const shared = { wallet, network: from, account, coins, ensureActive }
    const freshQuote = async () => {
        const quote = await quoteBridge({ walletId: wallet.id, from: from.chainId, to: to.chainId, amount })
        if (quote.amountOut < leastArriving(shown.amountOut)) throw new Error('The price changed too much. Try again.')
        return quote
    }
    const before = await freshQuote()
    await allowAmount({ ...shared, contract, symbol: ASSET, spender: pool, amount, allowance: before.allowance, record: { ...record, toAsset: ASSET }, limit: fees.permission, onStep })

    onStep('Sending…')
    const quote = await freshQuote()
    const call = { to: pool, value: 0n, data: depositData({ wallet, from, to, amount, quote }) }
    await signAndSend({ ...shared, call, limit: fees.action, record: { ...record, type: 'bridge', route: 'across', toAsset: ASSET, amount: amount.toString(), toAmount: quote.amountOut.toString(), toChainId: to.chainId } })
}
