import { base58 } from '@scure/base'
import { bytesToHex, decodeFunctionData, getAddress, pad, parseAbi } from 'viem'
import { mnemonicToAccount } from 'viem/accounts'
import { askSwap } from '../api/wallets'
import { coinOf } from './coins'
import { addressOn } from './networks'
import { tronWord } from './bridge'
import { deriveAddresses } from './others/signer'
import { allowAmount, permissionCalls, previewFees, signAndSend } from './swap'

const DIAMOND = '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE'
const OUTSIDE = '0x11f111f111f111F111f111f111F111f111f111F1'
const NONE = '0x0000000000000000000000000000000000000000'
const NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'
const TRON = 1000001950
const SOLANA = 1000005010
const codes = { [TRON]: 1885080386571452n, [SOLANA]: 1151111081099710n }
const ETHER = '0x4200000000000000000000000000000000000006'
const wrapped = {
    1: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    10: ETHER,
    130: ETHER,
    324: '0x5AEA5775959fBC2557Cc8789bC1bf90A239D9a91',
    480: ETHER,
    1868: ETHER,
    4326: ETHER,
    4663: '0x0bd7d308f8e1639fab988df18a8011f41eacad73',
    8453: ETHER,
    42161: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    57073: ETHER,
    59144: '0xe5D7C2a44FfDDf6b295A15c148167daaAf5Cf34f',
}
const diamonds = {
    59144: '0xDE1E598b81620773454588B85D6b5D4eEC32573e',
    324: '0x341e94069f53234fE6DabeF707aD424830525715',
    4326: '0x026F252016A7C47CDEf1F05a3Fc9E20C92a49C37',
    4663: '0xB477751B76CF82d00a686A1232f5fCD772414Af3',
    80094: '0xf909c4Ae16622898b885B89d7F839E0244851c66',
    130: '0x864b314D4C5a0399368609581d3E8933a63b9232',
    1868: '0x864b314D4C5a0399368609581d3E8933a63b9232',
    57073: '0x864b314D4C5a0399368609581d3E8933a63b9232',
}
const DEEPEST = 97n
const DEPOSIT_GAS = 600000n
const bigGas = { 42161: 2500000n, 324: 3800000n }
const MULTIPLIER = 10n ** 18n

const diamondAbi = parseAbi([
    'struct Bridge { bytes32 transactionId; string bridge; string integrator; address referrer; address sendingAssetId; address receiver; uint256 minAmount; uint256 destinationChainId; bool hasSourceSwaps; bool hasDestinationCall; }',
    'struct Step { address callTo; address approveTo; address sendingAssetId; address receivingAssetId; uint256 fromAmount; bytes callData; bool requiresDeposit; }',
    'struct Order { bytes32 nonEVMReceiver; bytes32 destinationAsset; address depositAddress; bytes32 quoteId; uint256 deadline; uint256 minAmountOut; address refundRecipient; bytes signature; }',
    'struct Across { bytes32 receiverAddress; bytes32 refundAddress; bytes32 sendingAssetId; bytes32 receivingAssetId; uint256 outputAmount; uint128 outputAmountMultiplier; bytes32 exclusiveRelayer; uint32 quoteTimestamp; uint32 fillDeadline; uint32 exclusivityParameter; bytes message; }',
    'function startBridgeTokensViaAcrossV4(Bridge bridge, Across order) payable',
    'function swapAndStartBridgeTokensViaAcrossV4(Bridge bridge, Step[] steps, Across order) payable',
    'function startBridgeTokensViaNEARIntents(Bridge bridge, Order order) payable',
    'function swapAndStartBridgeTokensViaNEARIntents(Bridge bridge, Step[] steps, Order order) payable',
])

const same = (one, two) => one.toLowerCase() === two.toLowerCase()

function diamondOf(chainId) {
    return diamonds[chainId] ?? DIAMOND
}

function addressWord(chainId, address) {
    if (chainId === TRON) return tronWord(address)
    if (chainId === SOLANA) {
        const bytes = base58.decode(address)
        if (bytes.length !== 32) throw new Error('This Solana address is not valid')
        return bytesToHex(bytes)
    }
    return pad(getAddress(address).toLowerCase())
}

function checkNear(order, bridge, { wallet, to, own, least, now }) {
    const { chainId } = to.network
    const { contract } = coinOf(chainId, to.symbol)
    return (codes[chainId] ? same(bridge.receiver, OUTSIDE) && same(order.nonEVMReceiver, addressWord(chainId, own)) : same(bridge.receiver, own))
        && same(order.destinationAsset, contract ? addressWord(chainId, contract) : pad(NATIVE.toLowerCase()))
        && same(order.refundRecipient, wallet.address)
        && order.minAmountOut >= least
        && order.deadline > now
}

function checkAcross(order, bridge, { wallet, to, own, least, now }) {
    const { chainId } = to.network
    const { contract } = coinOf(chainId, to.symbol)
    const asset = contract || wrapped[chainId]
    return !codes[chainId]
        && Boolean(asset)
        && (Boolean(contract) || to.symbol === 'ETH')
        && same(bridge.receiver, own)
        && same(order.receiverAddress, addressWord(chainId, own))
        && same(order.refundAddress, pad(wallet.address.toLowerCase()))
        && same(order.receivingAssetId, addressWord(chainId, asset))
        && order.message === '0x'
        && order.outputAmount >= least
        && (bridge.minAmount * order.outputAmountMultiplier) / MULTIPLIER >= least
        && BigInt(order.fillDeadline) > now
}

function checkOrder(quote, { wallet, from, to, amount }) {
    const { functionName, args } = decodeFunctionData({ abi: diamondAbi, data: quote.data })
    const bridge = args[0]
    const order = args.at(-1)
    const steps = args.length === 3 ? args[1] : []
    const { contract } = coinOf(from.network.chainId, from.symbol)
    const token = contract ? getAddress(contract) : NONE
    const own = addressOn(wallet, to.network)
    const started = steps.length > 0
        ? steps[0].fromAmount === amount && same(steps[0].sendingAssetId, token)
        : bridge.minAmount === amount && same(bridge.sendingAssetId, token)
    const details = { wallet, to, own, least: quote.least, now: BigInt(Math.floor(Date.now() / 1000)) }
    const safe = started
        && BigInt(quote.value) === (contract ? 0n : amount)
        && !bridge.hasDestinationCall
        && bridge.destinationChainId === (codes[to.network.chainId] ?? BigInt(to.network.chainId))
        && (functionName.endsWith('AcrossV4') ? checkAcross : checkNear)(order, bridge, details)
    if (!safe) throw new Error('This swap is not safe to sign')
}

export async function quoteLifi({ wallet, from, to, amount, slippage }) {
    const reply = await askSwap(wallet.id, 'lifi', { chainId: from.network.chainId, toChainId: to.network.chainId, from: from.symbol, to: to.symbol, amount: amount.toString(), slippage })
    const quote = { ...reply, amountOut: BigInt(reply.amountOut), least: BigInt(reply.least), allowance: BigInt(reply.allowance) }
    if (quote.least <= 0n || quote.amountOut < quote.least || quote.least * 100n < quote.amountOut * DEEPEST - 100n) throw new Error('This price could not be checked. Try again.')
    checkOrder(quote, { wallet, from, to, amount })
    return quote
}

function permissionsFor({ from, amount, quote }) {
    const { contract } = coinOf(from.network.chainId, from.symbol)
    return permissionCalls({ network: from.network, symbol: from.symbol, contract: contract && getAddress(contract), spender: diamondOf(from.network.chainId), amount, allowance: quote.allowance })
}

function callOf(quote, from) {
    return { to: diamondOf(from.network.chainId), value: BigInt(quote.value), data: quote.data }
}

export async function previewLifi({ wallet, from, coins, amount, quote }) {
    const permissions = permissionsFor({ from, amount, quote })
    const guess = (BigInt(quote.gas) * 3n) / 2n
    const floor = bigGas[from.network.chainId] ?? DEPOSIT_GAS
    return previewFees({
        wallet,
        network: from.network,
        coins,
        permissions,
        call: permissions.length > 0 ? null : callOf(quote, from),
        gasLimit: guess > floor ? guess : floor,
        value: BigInt(quote.value),
    })
}

export async function runLifi({ wallet, from, to, coins, amount, quote, fees, phrase, onStep, ensureActive }) {
    const account = mnemonicToAccount(phrase)
    if (account.address !== getAddress(wallet.address)) throw new Error('This wallet does not match its address')
    if (codes[to.network.chainId]) {
        const own = await deriveAddresses(phrase, [to.network])
        if (own[to.network.chainId] !== addressOn(wallet, to.network)) throw new Error('The receiving address does not belong to this wallet')
    }
    checkOrder(quote, { wallet, from, to, amount })
    const { contract } = coinOf(from.network.chainId, from.symbol)
    const shared = { wallet, network: from.network, account, coins, ensureActive }
    if (contract) {
        await allowAmount({ ...shared, contract: getAddress(contract), symbol: from.symbol, spender: diamondOf(from.network.chainId), amount, allowance: quote.allowance, record: { asset: from.symbol, toAsset: from.symbol }, limit: fees.permission, onStep })
    }
    onStep('Sending…')
    const record = { type: 'bridge', route: 'lifi', asset: from.symbol, toAsset: to.symbol, toChainId: to.network.chainId, amount: amount.toString(), toAmount: quote.amountOut.toString() }
    await signAndSend({ ...shared, call: callOf(quote, from), limit: fees.action, record })
}
