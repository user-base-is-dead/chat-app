import { encodeFunctionData, erc20Abi, getAddress, parseAbi } from 'viem'
import { entryPoint08Address, getUserOperationHash, getUserOperationTypedData } from 'viem/account-abstraction'
import { mnemonicToAccount } from 'viem/accounts'
import { getSwapFee } from '../api/wallets'
import { shortAmount } from './amounts'
import { coinOf } from './coins'
import { ACCOUNT_CODE, signApproval } from './gasless'
import { buildSwap, leastOut, ROUTER } from './swap'

const MAX_FEE = 6n * 10n ** 18n
const SWAP_CALL_GAS = 750000n
const accountAbi = parseAbi(['function executeBatch((address target, uint256 value, bytes data)[] calls)'])

function tokenCall(chainId, functionName, args) {
    return {
        target: getAddress(coinOf(chainId, 'USDT').contract),
        value: 0n,
        data: encodeFunctionData({ abi: erc20Abi, functionName, args }),
    }
}

function operationOf(prepared) {
    const { chainId, sender, amount, fee, collector, operationNonce, data } = prepared
    return {
        sender,
        nonce: BigInt(operationNonce),
        factory: '0x7702',
        factoryData: '0x',
        callData: encodeFunctionData({
            abi: accountAbi,
            functionName: 'executeBatch',
            args: [[
                tokenCall(chainId, 'approve', [ROUTER, amount]),
                { target: ROUTER, value: 0n, data },
                tokenCall(chainId, 'transfer', [collector, fee]),
            ]],
        }),
        callGasLimit: SWAP_CALL_GAS,
        verificationGasLimit: 150000n,
        preVerificationGas: 0n,
        maxFeePerGas: 0n,
        maxPriorityFeePerGas: 0n,
        signature: '0x',
        authorization: { address: ACCOUNT_CODE },
    }
}

export async function swapFeeInUsdt(wallet) {
    const quote = await getSwapFee(wallet.id)
    return quote.ready && quote.networkFee <= MAX_FEE ? quote : null
}

export async function prepareGaslessSwap({ wallet, network, to, amount, have, quote, slippage }) {
    const { decimals } = coinOf(network.chainId, 'USDT')
    const fee = await swapFeeInUsdt(wallet)
    if (!fee) throw new Error('Paying the fee in USDT is not available right now.')
    if (amount + fee.networkFee > have) throw new Error(`Not enough USDT. You need ${shortAmount(amount + fee.networkFee, decimals)} USDT with the fee`)
    const least = leastOut(quote.raw.amountOut, slippage)
    const { call, amountOut } = await buildSwap({ wallet, network, from: 'USDT', to: to.symbol, amount, summary: quote.raw.summary, slippage, least })
    if (call.value !== 0n) throw new Error('This swap is not safe to sign')
    return {
        readyAt: Date.now(),
        chainId: network.chainId,
        sender: getAddress(wallet.address),
        amount,
        fee: fee.networkFee,
        collector: getAddress(fee.collector),
        delegated: fee.delegated,
        accountNonce: fee.accountNonce,
        operationNonce: fee.operationNonce,
        data: call.data,
        toAsset: to.symbol,
        toAmount: String(amountOut),
    }
}

export async function signGaslessSwap(prepared, phrase) {
    const account = mnemonicToAccount(phrase)
    if (account.address !== prepared.sender) throw new Error('This wallet does not match its address')
    const details = { chainId: prepared.chainId, entryPointAddress: entryPoint08Address, userOperation: operationOf(prepared) }
    return {
        op: getUserOperationHash({ ...details, entryPointVersion: '0.8' }),
        signature: await account.signTypedData(getUserOperationTypedData(details)),
        authorization: prepared.delegated ? undefined : await signApproval(prepared, account),
        amount: prepared.amount.toString(),
        networkFee: prepared.fee.toString(),
        toAsset: prepared.toAsset,
        toAmount: prepared.toAmount,
        data: prepared.data,
        nonce: prepared.operationNonce,
    }
}
