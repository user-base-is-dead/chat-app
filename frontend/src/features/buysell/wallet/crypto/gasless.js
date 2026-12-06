import { encodeFunctionData, erc20Abi, getAddress, parseAbi } from 'viem'
import { entryPoint08Address, getUserOperationHash, getUserOperationTypedData } from 'viem/account-abstraction'
import { mnemonicToAccount } from 'viem/accounts'
import { getFee } from '../api/wallets'
import { shortAmount } from './amounts'
import { coinOf } from './coins'

export const ACCOUNT_CODE = '0xe6Cae83BdE06E4c305530e199D7217f42808555B'
const MAX_FEE = 6n * 10n ** 18n
const accountAbi = parseAbi(['function executeBatch((address target, uint256 value, bytes data)[] calls)'])

function usdtTransfer(chainId, recipient, amount) {
    return {
        target: coinOf(chainId, 'USDT').contract,
        value: 0n,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [recipient, amount] }),
    }
}

function operationOf(prepared) {
    const { chainId, sender, recipient, amount, fee, collector, operationNonce } = prepared
    return {
        sender,
        nonce: BigInt(operationNonce),
        factory: '0x7702',
        factoryData: '0x',
        callData: encodeFunctionData({
            abi: accountAbi,
            functionName: 'executeBatch',
            args: [[usdtTransfer(chainId, recipient, amount), usdtTransfer(chainId, collector, fee)]],
        }),
        callGasLimit: 200000n,
        verificationGasLimit: 150000n,
        preVerificationGas: 0n,
        maxFeePerGas: 0n,
        maxPriorityFeePerGas: 0n,
        signature: '0x',
        authorization: { address: ACCOUNT_CODE },
    }
}

export async function prepareGasless({ wallet, network, coins, recipient, amount, all }) {
    const { decimals } = coinOf(network.chainId, 'USDT')
    const to = getAddress(recipient)
    const quote = await getFee(wallet.id, to)
    if (!quote.ready) return null

    const fee = quote.networkFee + quote.serviceFee
    if (fee > MAX_FEE) throw new Error('The network fee is too high right now')
    const value = all ? coins.USDT - fee : amount
    if (value <= 0n) throw new Error(`Not enough USDT. The fee is ${shortAmount(fee, decimals)} USDT`)
    if (value + fee > coins.USDT) throw new Error(`Not enough USDT. You need ${shortAmount(value + fee, decimals)} USDT with the fee`)

    return {
        gasless: true,
        readyAt: Date.now(),
        network,
        symbol: 'USDT',
        decimals,
        chainId: network.chainId,
        sender: getAddress(wallet.address),
        recipient: to,
        amount: value,
        fee,
        networkFee: quote.networkFee,
        serviceFee: quote.serviceFee,
        collector: getAddress(quote.collector),
        delegated: quote.delegated,
        accountNonce: quote.accountNonce,
        operationNonce: quote.operationNonce,
    }
}

export async function signApproval(prepared, account) {
    const { r, s, yParity, nonce } = await account.signAuthorization({
        contractAddress: ACCOUNT_CODE,
        chainId: prepared.chainId,
        nonce: prepared.accountNonce,
    })
    return { r, s, yParity, nonce }
}

export async function signGasless(prepared, phrase) {
    const account = mnemonicToAccount(phrase)
    const details = {
        chainId: prepared.chainId,
        entryPointAddress: entryPoint08Address,
        userOperation: operationOf(prepared),
    }
    return {
        op: getUserOperationHash({ ...details, entryPointVersion: '0.8' }),
        signature: await account.signTypedData(getUserOperationTypedData(details)),
        authorization: prepared.delegated ? undefined : await signApproval(prepared, account),
        recipient: prepared.recipient,
        amount: prepared.amount.toString(),
        networkFee: prepared.networkFee.toString(),
        serviceFee: prepared.serviceFee.toString(),
        nonce: prepared.operationNonce,
    }
}
