import { encodeFunctionData, erc20Abi, getAddress, isAddress, keccak256, zeroAddress } from 'viem'
import { mnemonicToAccount } from 'viem/accounts'
import { getQuote } from '../api/wallets'
import { coinOf, isCoinContract, labelOf } from './coins'
import { networkOf } from './networks'

const MAX_GAS = 3000000n

export function nativeShort(message, network, fee, required = fee) {
    const error = new Error(message)
    error.code = 'need_native'
    error.network = network
    error.fee = fee
    error.required = required
    error.readyAt = Date.now()
    return error
}

export function recipientError(recipient, wallet, chainId) {
    if (!isAddress(recipient)) return 'Enter a valid address. It starts with 0x'
    const address = getAddress(recipient)
    if (address === zeroAddress) return 'This address cannot receive coins'
    if (address === getAddress(wallet.address)) return 'This is the same wallet'
    if (isCoinContract(chainId, address)) return 'This is a coin contract, not a wallet'
    return null
}

export async function prepareTransfer({ wallet, network, symbol, coins, recipient, amount, all }) {
    const { chainId, native } = network
    const coin = coinOf(chainId, symbol)
    const { maxGasPrice, extraFee = 0n } = networkOf(chainId)
    const isNative = symbol === native
    const to = getAddress(recipient)
    if (coin.contract && to === getAddress(coin.contract)) throw new Error('This is a coin contract, not a wallet')
    const quote = await getQuote(wallet.id, chainId, symbol, to, all && isNative ? 1n : amount)
    const gas = isNative ? quote.gas : (quote.gas * 12n) / 10n
    const gasPrice = (quote.gasPrice * 11n) / 10n
    if (gasPrice > maxGasPrice || gas > MAX_GAS) throw new Error('The network fee is too high right now')

    const fee = gas * gasPrice + extraFee
    const value = all && isNative ? coins[native] - fee : amount
    if (value <= 0n) throw nativeShort(`Not enough ${native} for the network fee`, network, fee)
    if (coins[native] < (isNative ? value + fee : fee)) throw nativeShort(`Not enough ${native} for the network fee`, network, fee, isNative ? value + fee : fee)
    if (!isNative && (coins[symbol] ?? 0n) < value) throw new Error(`Not enough ${labelOf(symbol)}`)

    const call = isNative
        ? { to, value }
        : {
            to: coin.contract,
            value: 0n,
            data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, value] }),
        }
    return {
        readyAt: Date.now(),
        network,
        symbol,
        decimals: coin.decimals,
        recipient: to,
        amount: value,
        fee,
        transaction: { type: 'legacy', chainId, nonce: quote.nonce, gasPrice, gas, ...call },
    }
}

export async function signTransfer(prepared, phrase) {
    const rawTransaction = await mnemonicToAccount(phrase).signTransaction(prepared.transaction)
    return {
        rawTransaction,
        hash: keccak256(rawTransaction),
        chainId: prepared.network.chainId,
        asset: prepared.symbol,
        recipient: prepared.recipient,
        amount: prepared.amount.toString(),
        networkFee: prepared.fee.toString(),
        nonce: prepared.transaction.nonce,
    }
}
