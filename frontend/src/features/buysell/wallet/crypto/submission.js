import { getTransfer } from '../api/wallets'

const REVIEW_FOR = 2 * 60 * 1000
const SOLANA_REVIEW_FOR = 60 * 1000
const notTried = new Set(['fees_paused', 'too_many_requests', 'too_many_transfers'])

export class Unconfirmed extends Error {
    constructor(attempt) {
        super('We could not confirm this transfer')
        this.attempt = attempt
    }
}

function outcomeUnknown(error) {
    if (notTried.has(error.code)) return false
    return error.code === 'transfer_unknown' || error.code === 'timeout' || error.status === 0 || error.status >= 500
}

export function isOld(prepared) {
    return Date.now() - prepared.readyAt > (prepared.network.kind === 'solana' ? SOLANA_REVIEW_FOR : REVIEW_FOR)
}

export async function submit({ walletId, hash, type = 'transfer', send }) {
    try {
        return await send()
    } catch (error) {
        if (outcomeUnknown(error)) throw new Unconfirmed({ walletId, hash, type, send })
        throw error
    }
}

export async function outcomeOf({ walletId, hash }) {
    const { item, seen } = await getTransfer(walletId, hash)
    if (!item) return 'missing'
    if (item.status !== 'pending') return item.status
    return seen === 'yes' ? 'waiting' : seen === 'no' ? 'missing' : 'unsure'
}

export async function repeat(attempt) {
    await submit(attempt)
}
