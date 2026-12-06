import { concatHex, encodeFunctionData, erc20Abi, getAddress, isAddress, isHex, parseAbi, recoverAddress } from 'viem'
import { entryPoint08Abi, entryPoint08Address, getUserOperationHash, toPackedUserOperation } from 'viem/account-abstraction'
import { hashAuthorization } from 'viem/utils'
import { ACCOUNT_CODE, client, network, SWAP_ROUTER } from './network.js'

const accountAbi = parseAbi(['function executeBatch((address target, uint256 value, bytes data)[] calls)'])
const DELEGATED_CODE = concatHex(['0xef0100', ACCOUNT_CODE]).toLowerCase()
const TRANSFER_GAS = { call: 200000n, check: 900000n, send: 700000n }
const SWAP_GAS = { call: 750000n, check: 900000n, send: 900000n }
const MAX_SWAP_DATA = 48000

export class Refused extends Error {
    constructor(code, message) {
        super(message)
        this.code = code
    }
}

function quantity(value) {
    if (typeof value !== 'string' || !/^\d{1,78}$/.test(value)) throw new Refused('invalid', 'Amount is not valid')
    return BigInt(value)
}

function address(value) {
    if (!isAddress(value, { strict: false })) throw new Refused('invalid', 'Address is not valid')
    return getAddress(value)
}

function transferCall(recipient, amount) {
    return {
        target: network.usdt,
        value: 0n,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [recipient, amount] }),
    }
}

function approveCall(spender, amount) {
    return {
        target: network.usdt,
        value: 0n,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] }),
    }
}

function swapData(value) {
    if (!isHex(value) || value.length < 10 || value.length > MAX_SWAP_DATA || value.length % 2 !== 0) throw new Refused('invalid', 'Swap is not valid')
    return value.toLowerCase()
}

export function buildOperation(body, collector) {
    const amount = quantity(body.amount)
    const fee = quantity(body.fee)
    const recipient = address(body.recipient)
    return signedOperation(body, [transferCall(recipient, amount), transferCall(collector, fee)], amount + fee, TRANSFER_GAS)
}

export function buildSwapOperation(body, collector) {
    const amount = quantity(body.amount)
    const fee = quantity(body.fee)
    if (amount <= 0n || fee <= 0n) throw new Refused('invalid', 'Amount is not valid')
    const calls = [approveCall(SWAP_ROUTER, amount), { target: SWAP_ROUTER, value: 0n, data: swapData(body.data) }, transferCall(collector, fee)]
    return signedOperation(body, calls, amount + fee, SWAP_GAS)
}

function signedOperation(body, calls, total, gas) {
    if (!isHex(body.signature) || body.signature.length !== 132) throw new Refused('invalid', 'Signature is not valid')
    const operation = {
        sender: address(body.sender),
        nonce: quantity(body.nonce),
        factory: '0x7702',
        factoryData: '0x',
        callData: encodeFunctionData({
            abi: accountAbi,
            functionName: 'executeBatch',
            args: [calls],
        }),
        callGasLimit: gas.call,
        verificationGasLimit: 150000n,
        preVerificationGas: 0n,
        maxFeePerGas: 0n,
        maxPriorityFeePerGas: 0n,
        signature: body.signature,
        authorization: { address: ACCOUNT_CODE },
    }
    const hash = getUserOperationHash({
        chainId: network.chainId,
        entryPointAddress: entryPoint08Address,
        entryPointVersion: '0.8',
        userOperation: operation,
    })
    if (hash !== body.op) throw new Refused('invalid', 'The signed transfer does not match')
    return { operation, hash, total, gas }
}

async function readAuthorization(body, sender) {
    const { nonce, r, s, yParity } = body.authorization ?? {}
    if (!Number.isSafeInteger(nonce) || !isHex(r) || !isHex(s) || (yParity !== 0 && yParity !== 1)) {
        throw new Refused('invalid', 'Wallet approval is missing')
    }
    const authorization = { address: ACCOUNT_CODE, chainId: network.chainId, nonce, r, s, yParity }
    const signer = await recoverAddress({ hash: hashAuthorization(authorization), signature: { r, s, yParity } })
    const [latest, pending] = await Promise.all([
        client.getTransactionCount({ address: sender, blockTag: 'latest' }),
        client.getTransactionCount({ address: sender, blockTag: 'pending' }),
    ])
    if (signer !== sender || nonce !== latest || nonce !== pending) throw new Refused('stale', 'Another transfer is still running. Try again.')
    return authorization
}

export async function checkOperation(body, { operation, total, gas }, feeWallet) {
    const [code, balance] = await Promise.all([
        client.getCode({ address: operation.sender }),
        client.readContract({ address: network.usdt, abi: erc20Abi, functionName: 'balanceOf', args: [operation.sender] }),
    ])
    if (balance < total) throw new Refused('balance', 'Not enough USDT for this transfer and its fee')

    const delegated = code?.toLowerCase() === DELEGATED_CODE
    const authorizationList = delegated ? undefined : [await readAuthorization(body, operation.sender)]
    const data = encodeFunctionData({
        abi: entryPoint08Abi,
        functionName: 'handleOps',
        args: [[toPackedUserOperation(operation)], feeWallet],
    })
    try {
        await client.call({
            account: feeWallet,
            to: entryPoint08Address,
            data,
            gas: gas.check,
            stateOverride: delegated ? undefined : [{ address: operation.sender, code: DELEGATED_CODE }],
        })
    } catch (error) {
        console.warn('operation refused by the network', error.shortMessage ?? error.message)
        throw new Refused('rejected', 'The network rejected this transfer')
    }
    return { to: entryPoint08Address, data, authorizationList, gas: gas.send }
}
