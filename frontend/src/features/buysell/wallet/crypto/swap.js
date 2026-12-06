import { decodeFunctionData, encodeFunctionData, erc20Abi, getAddress, keccak256, parseAbi, toHex } from 'viem'
import { mnemonicToAccount } from 'viem/accounts'
import { askSwap, sendTransfer } from '../api/wallets'
import { shortAmount } from './amounts'
import { coinOf } from './coins'
import { networkOf } from './networks'
import { outcomeOf, pendingSubmission, submit, Unconfirmed } from './submission'
import { nativeShort } from './transfer'

export const ROUTER = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5'
const NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'
const MAX_GAS = 5000000n
const WAIT_EVERY = 3000
const WAIT_ROUNDS = 60
const BUILD_TOLERANCE = 50
const SMALLEST_SWAP_GAS = 300000n

const routerAbi = parseAbi([
    'struct Description { address srcToken; address dstToken; address[] srcReceivers; uint256[] srcAmounts; address[] feeReceivers; uint256[] feeAmounts; address dstReceiver; uint256 amount; uint256 minReturnAmount; uint256 flags; bytes permit; }',
    'struct Execution { address callTarget; address approveTarget; bytes targetData; Description desc; bytes clientData; }',
    'function swap(Execution execution) payable returns (uint256, uint256)',
    'function swapSimpleMode(address caller, Description desc, bytes executorData, bytes clientData) returns (uint256, uint256)',
])

function tokenAddress(chainId, symbol) {
    return getAddress(coinOf(chainId, symbol).contract || NATIVE)
}

export async function quoteSwap({ wallet, network, from, to, amount }) {
    const quote = await askSwap(wallet.id, 'quote', { chainId: network.chainId, from, to, amount: amount.toString() })
    return { ...quote, amountOut: BigInt(quote.amountOut), allowance: BigInt(quote.allowance), usdIn: Number(quote.usdIn), usdOut: Number(quote.usdOut) }
}

export function leastOut(amountOut, slippage) {
    return (amountOut * BigInt(10000 - slippage)) / 10000n
}

export function surelyOut(amountOut, slippage) {
    return leastOut(leastOut(amountOut, slippage), BUILD_TOLERANCE)
}

function checkCall(built, { wallet, network, from, to, amount, least }) {
    if (getAddress(built.to) !== ROUTER) throw new Error('This swap is not safe to sign')
    const { functionName, args } = decodeFunctionData({ abi: routerAbi, data: built.data })
    const desc = functionName === 'swap' ? args[0].desc : args[1]
    const native = !coinOf(network.chainId, from).contract
    const safe = getAddress(desc.srcToken) === tokenAddress(network.chainId, from)
        && getAddress(desc.dstToken) === tokenAddress(network.chainId, to)
        && getAddress(desc.dstReceiver) === getAddress(wallet.address)
        && desc.amount === amount
        && desc.minReturnAmount >= least
        && desc.feeReceivers.length === 0
        && BigInt(built.value) === (native ? amount : 0n)
    if (!safe) throw new Error('This swap is not safe to sign')
}

export async function feeFor(wallet, network, call) {
    const quote = await askSwap(wallet.id, 'prepare', { chainId: network.chainId, to: call.to, data: call.data, value: toHex(call.value) })
    const { maxGasPrice, extraFee = 0n } = networkOf(network.chainId)
    const gas = (BigInt(quote.gas) * 13n) / 10n
    const gasPrice = (BigInt(quote.gasPrice) * 11n) / 10n
    if (gasPrice > maxGasPrice || gas > MAX_GAS) throw new Error('The network fee is too high right now')
    const fee = gas * gasPrice + extraFee
    return { fee, gasPrice, transaction: { type: 'legacy', chainId: network.chainId, nonce: Number(quote.nonce), gas, gasPrice, ...call } }
}

function withRoom(fee) {
    return (fee * 5n) / 4n
}

export function permissionCalls({ network, symbol, contract, spender, amount, allowance }) {
    if (!contract || allowance >= amount) return []
    const clear = allowance > 0n && symbol === 'USDT' && network.chainId === 1
    return (clear ? [0n, amount] : [amount]).map((allowed) => ({
        to: contract,
        value: 0n,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, allowed] }),
    }))
}

export async function previewFees({ wallet, network, coins, permissions, call, gasLimit, value }) {
    const first = await feeFor(wallet, network, permissions[0] ?? call)
    const permission = permissions.length > 0 ? withRoom(first.fee) : 0n
    const { extraFee = 0n } = networkOf(network.chainId)
    const action = permissions.length > 0 ? withRoom(gasLimit * first.gasPrice + extraFee) : withRoom(first.fee)
    const total = permission * BigInt(permissions.length) + action
    const fees = { permission, count: permissions.length, action, total }
    if ((coins?.[network.native] ?? 0n) < total + value) {
        const error = nativeShort(`Not enough ${network.native} for the network fee. Keep at least ${shortAmount(total, coinOf(network.chainId, network.native).decimals)} ${network.native} for it.`, network, total)
        error.fees = fees
        throw error
    }
    return fees
}

export async function signAndSend({ wallet, network, account, call, coins, record, limit, ensureActive }) {
    const { fee, transaction } = await feeFor(wallet, network, call)
    if (fee > limit) throw new Error('The network fee went up. Check the fee again.')
    if (coins[network.native] < call.value + fee) throw new Error(`Not enough ${network.native} for the network fee`)
    ensureActive()
    const rawTransaction = await account.signTransaction(transaction)
    const hash = keccak256(rawTransaction)
    const payload = { rawTransaction, hash, chainId: network.chainId, recipient: call.to, networkFee: fee.toString(), nonce: transaction.nonce, ...record }
    await submit({ walletId: wallet.id, hash, type: record.type, ensureActive, send: () => sendTransfer(wallet.id, payload) })
    return hash
}

async function waitFor(wallet, hash, ensureActive) {
    for (let round = 0; round < WAIT_ROUNDS; round += 1) {
        await new Promise((resolve) => setTimeout(resolve, WAIT_EVERY))
        ensureActive()
        const status = await outcomeOf({ walletId: wallet.id, hash }).catch(() => null)
        if (status === 'done') return
        if (status === 'failed') throw new Error('The network refused the permission step')
    }
    throw new Unconfirmed(pendingSubmission(wallet.id) ?? { walletId: wallet.id, hash, type: 'approve' })
}

export async function allowAmount({ contract, symbol, spender, amount, allowance, record, limit, onStep, ...shared }) {
    const calls = permissionCalls({ network: shared.network, symbol, contract, spender, amount, allowance })
    for (const call of calls) {
        onStep('Giving permission for this amount…')
        const hash = await signAndSend({ ...shared, call, limit, record: { ...record, type: 'approve', amount: '0', toAmount: '0' } })
        onStep('Waiting for permission confirmation…')
        await waitFor(shared.wallet, hash, shared.ensureActive)
    }
    return calls.length > 0
}

export async function buildSwap({ wallet, network, from, to, amount, summary, slippage, least }) {
    const built = await askSwap(wallet.id, 'build', { chainId: network.chainId, summary, slippage })
    checkCall(built, { wallet, network, from, to, amount, least: leastOut(least, BUILD_TOLERANCE) })
    return { call: { to: ROUTER, value: BigInt(built.value), data: built.data }, amountOut: built.amountOut }
}

export async function previewSwap({ wallet, network, coins, from, to, amount, quote, slippage }) {
    const { contract } = coinOf(network.chainId, from)
    const permissions = permissionCalls({ network, symbol: from, contract: contract && getAddress(contract), spender: ROUTER, amount, allowance: quote.allowance })
    const least = leastOut(quote.amountOut, slippage)
    const call = permissions.length > 0 ? null : (await buildSwap({ wallet, network, from, to, amount, summary: quote.summary, slippage, least })).call
    const guess = BigInt(quote.gas || 0) * 2n
    return previewFees({ wallet, network, coins, permissions, call, gasLimit: guess > SMALLEST_SWAP_GAS ? guess : SMALLEST_SWAP_GAS, value: contract ? 0n : amount })
}

export async function runSwap({ wallet, network, coins, from, to, amount, quote, slippage, fees, phrase, onStep, ensureActive }) {
    const account = mnemonicToAccount(phrase)
    if (account.address !== getAddress(wallet.address)) throw new Error('This wallet does not match its address')
    const coin = coinOf(network.chainId, from)
    const least = leastOut(quote.amountOut, slippage)
    const record = { asset: from, toAsset: to }

    const asked = coin.contract ? await allowAmount({ wallet, network, account, coins, contract: getAddress(coin.contract), symbol: from, spender: ROUTER, amount, allowance: quote.allowance, record, limit: fees.permission, onStep, ensureActive }) : false

    onStep('Swapping…')
    let summary = quote.summary
    if (asked) {
        const fresh = await quoteSwap({ wallet, network, from, to, amount })
        if (fresh.amountOut < least) throw new Error('The price changed too much. Try again.')
        summary = fresh.summary
    }
    const { call, amountOut } = await buildSwap({ wallet, network, from, to, amount, summary, slippage, least })
    await signAndSend({ wallet, network, account, coins, call, limit: fees.action, ensureActive, record: { ...record, type: 'swap', amount: amount.toString(), toAmount: amountOut } })
}
