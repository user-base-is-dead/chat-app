import { getTransfer } from '../api/wallets'

const REVIEW_FOR = 2 * 60 * 1000
const SOLANA_REVIEW_FOR = 60 * 1000
const notTried = new Set(['fees_paused', 'too_many_requests', 'too_many_transfers'])
const live = new Map()
const journalKey = walletId => `civenth.wallet.submission.${walletId}`

export class Unconfirmed extends Error {
    constructor(attempt) {
        super('We could not confirm this transfer')
        this.attempt = attempt
    }
}

function outcomeUnknown(error) {
    if (notTried.has(error.code)) return false
    return error.code === 'transfer_unknown' || error.code === 'transfer_exists' || error.code === 'timeout'
        || !(error.status >= 400 && error.status < 500)
}

export function isOld(prepared) {
    return Date.now() - prepared.readyAt > (prepared.network.kind === 'solana' ? SOLANA_REVIEW_FOR : REVIEW_FOR)
}

export function pendingSubmission(walletId) {
    const current = live.get(walletId)
    try {
        const saved = JSON.parse(localStorage.getItem(journalKey(walletId)))
        if (saved?.walletId !== walletId || typeof saved.hash !== 'string' || !saved.hash) return null
        return current?.hash === saved.hash ? current : saved
    } catch {
        return current ?? null
    }
}

function clearSubmission({ walletId, hash }) {
    if (pendingSubmission(walletId)?.hash === hash) localStorage.removeItem(journalKey(walletId))
    if (live.get(walletId)?.hash === hash) live.delete(walletId)
}

async function sendOnce(attempt, retry) {
    const { walletId, hash, type, send } = attempt
    const current = pendingSubmission(walletId)
    if (current && (!retry || current.hash !== hash || !current.send)) throw new Unconfirmed(current)
    if (!retry) {
        try {
            localStorage.setItem(journalKey(walletId), JSON.stringify({ walletId, hash, type }))
        } catch {
            throw new Error('Transaction status could not be saved on this device. Reopen the wallet before sending.')
        }
        live.set(walletId, attempt)
    }
    try {
        const result = await send()
        if (!result?.id) throw new Unconfirmed(attempt)
        if (type !== 'approve' && (!retry || result.status === 'done')) clearSubmission(attempt)
        return result
    } catch (error) {
        if (retry || outcomeUnknown(error)) throw new Unconfirmed(attempt)
        clearSubmission(attempt)
        throw error
    }
}

function withSubmissionLock(attempt, action) {
    const locks = navigator.locks
    if (!locks) return action()
    return locks.request(journalKey(attempt.walletId), { ifAvailable: true }, lock => {
        if (lock) return action()
        const current = pendingSubmission(attempt.walletId)
        if (current) throw new Unconfirmed(current)
        throw new Error('A payment is already being submitted in another tab.')
    })
}

export function submit({ walletId, hash, type = 'transfer', send, ensureActive }) {
    const attempt = { walletId, hash, type, send }
    return withSubmissionLock(attempt, () => {
        ensureActive?.()
        return sendOnce(attempt, false)
    })
}

export async function outcomeOf({ walletId, hash }) {
    const { item, seen } = await getTransfer(walletId, hash)
    if (!item) return 'missing'
    if (item.status === 'done' || item.status === 'failed') {
        const clear = () => clearSubmission({ walletId, hash })
        if (navigator.locks) await navigator.locks.request(journalKey(walletId), clear)
        else clear()
        return item.status
    }
    return seen === 'yes' ? 'waiting' : seen === 'no' ? 'missing' : 'unsure'
}

export function repeat(attempt) {
    return withSubmissionLock(attempt, () => sendOnce(attempt, true))
}
