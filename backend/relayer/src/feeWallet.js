import { createWalletClient, formatEther, keccak256 } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { chain, client, transport } from './network.js'
import { Refused } from './operation.js'
import { feeKey, rememberSent } from './store.js'

const GAS_LIMIT = 700000n
const MAX_GAS_PRICE = 20n * 10n ** 9n
const LOW_BALANCE = 5n * 10n ** 15n

const account = privateKeyToAccount(feeKey())
const wallet = createWalletClient({ account, chain, transport })

let queue = Promise.resolve()
let nextNonce = 0

export const feeAddress = account.address

export async function feeStatus() {
    const [balance, gasPrice] = await Promise.all([client.getBalance({ address: account.address }), client.getGasPrice()])
    if (balance < LOW_BALANCE) console.warn(`Fee wallet is low: ${formatEther(balance)} BNB at ${account.address}`)
    return { balance, gasPrice, ready: balance >= GAS_LIMIT * gasPrice && gasPrice <= MAX_GAS_PRICE }
}

async function sendNow(op, call) {
    const { gasPrice, ready } = await feeStatus()
    if (!ready) throw new Refused('empty', 'Transfers are paused right now. Try again later.')
    const pending = await client.getTransactionCount({ address: account.address, blockTag: 'pending' })
    const nonce = Math.max(pending, nextNonce)
    const { gas, ...rest } = call
    const signed = await wallet.signTransaction({
        ...rest,
        type: call.authorizationList ? 'eip7702' : 'eip1559',
        nonce,
        gas: gas ?? GAS_LIMIT,
        maxFeePerGas: gasPrice,
        maxPriorityFeePerGas: gasPrice,
        value: 0n,
    })
    const hash = keccak256(signed)
    rememberSent(op, hash)
    try {
        await client.sendRawTransaction({ serializedTransaction: signed })
        nextNonce = nonce + 1
    } catch (error) {
        nextNonce = 0
        if (!/already known/i.test(error.details ?? error.message)) throw error
    }
    return hash
}

export function sendOperation(op, call) {
    const task = queue.then(() => sendNow(op, call))
    queue = task.catch(() => {})
    return task
}
