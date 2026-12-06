import { useCallback, useEffect, useRef, useState } from 'react'
import { getBalances } from './api/wallets'
import { enabledNetworks } from './crypto/networks'
import { usePolling } from './usePolling'

const FAST = 3000
const SLOW_ROUNDS = 5
const EXTRA_ROUNDS = 100
const LIST_EVERY = 45000
const MISSES = 2
const PARALLEL = 4
const URGENT = 0
const MAIN = 1
const EXTRA = 2
const BACKGROUND = 3

const isHeld = (chain) => Object.values(chain?.coins ?? {}).some((amount) => amount > 0n)

export function useBalances(networks, wallets, openId, walletIds) {
    const [balances, setBalances] = useState({})
    const latest = useRef(balances)
    const rounds = useRef(0)
    const requests = useRef(new Map())
    const waiting = useRef([])
    const running = useRef(0)

    useEffect(() => {
        latest.current = balances
    }, [balances])

    const fetchChain = useCallback(async (walletId, chainId) => {
        try {
            const { coins, tokens } = await getBalances(walletId, chainId)
            setBalances((previous) => ({ ...previous, [walletId]: { ...previous[walletId], [chainId]: { coins, tokens, misses: 0, failed: false } } }))
        } catch {
            setBalances((previous) => {
                const known = previous[walletId]?.[chainId]
                const misses = (known?.misses ?? 0) + 1
                return { ...previous, [walletId]: { ...previous[walletId], [chainId]: { ...known, misses, failed: misses >= MISSES } } }
            })
        }
    }, [])

    const pump = useCallback(() => {
        const next = () => {
            while (running.current < PARALLEL && waiting.current.length) {
                waiting.current.sort((a, b) => a.priority - b.priority)
                const job = waiting.current.shift()
                running.current += 1
                fetchChain(job.walletId, job.chainId).finally(() => {
                    running.current -= 1
                    job.done()
                    next()
                })
            }
        }
        next()
    }, [fetchChain])

    const loadChain = useCallback((walletId, chainId, priority = URGENT) => {
        const key = `${walletId}:${chainId}`
        const pending = requests.current.get(key)
        if (pending) {
            const queued = waiting.current.find((job) => job.key === key)
            if (queued) queued.priority = Math.min(queued.priority, priority)
            return pending
        }
        const request = new Promise((done) => {
            waiting.current.push({ key, walletId, chainId, priority, done })
        }).finally(() => requests.current.delete(key))
        requests.current.set(key, request)
        pump()
        return request
    }, [pump])

    const loadWallet = useCallback((walletId) => Promise.all(
        enabledNetworks(wallets.find((item) => item.id === walletId), networks).map(({ chainId }) => loadChain(walletId, chainId, URGENT)),
    ), [networks, wallets, loadChain])

    usePolling(async () => {
        if (!openId) return
        const round = rounds.current
        const all = round % SLOW_ROUNDS === 0
        rounds.current += 1
        const due = enabledNetworks(wallets.find((item) => item.id === openId), networks).filter(({ chainId, extra }, index) => {
            const known = latest.current[openId]?.[chainId]
            if (index === 0 || (!extra && known && !known.coins)) return true
            if (extra && !isHeld(known)) return known?.coins ? round % EXTRA_ROUNDS === 0 : round % SLOW_ROUNDS === 0
            return extra ? round % SLOW_ROUNDS === 0 : all || isHeld(known)
        })
        await Promise.all(due.map(({ chainId, extra }, index) => {
            const known = latest.current[openId]?.[chainId]
            const priority = index === 0 || isHeld(known) ? URGENT : extra ? EXTRA : MAIN
            return loadChain(openId, chainId, priority)
        }))
    }, FAST, openId ?? '')

    usePolling(async (alive) => {
        for (const walletId of walletIds) {
            if (!alive()) return
            if (walletId === openId) continue
            const known = latest.current[walletId]
            const mine = enabledNetworks(wallets.find((item) => item.id === walletId), networks)
            for (const { chainId, extra } of mine) {
                if (!alive()) return
                if (!known?.[chainId] || isHeld(known[chainId]) || !extra) await loadChain(walletId, chainId, BACKGROUND)
            }
        }
    }, LIST_EVERY, walletIds.join(','))

    return { balances, loadWallet, loadChain }
}
