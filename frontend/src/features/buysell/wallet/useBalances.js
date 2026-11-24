import { useCallback, useEffect, useRef, useState } from 'react'
import { getBalances } from './api/wallets'
import { enabledNetworks } from './crypto/networks'
import { usePolling } from './usePolling'

const FAST = 3000
const SLOW_ROUNDS = 5
const EXTRA_ROUNDS = 100
const LIST_EVERY = 45000

const isHeld = (chain) => Object.values(chain?.coins ?? {}).some((amount) => amount > 0n)

export function useBalances(networks, wallets, openId, walletIds) {
    const [balances, setBalances] = useState({})
    const latest = useRef(balances)
    const rounds = useRef(0)

    useEffect(() => {
        latest.current = balances
    }, [balances])

    const loadChain = useCallback(async (walletId, chainId) => {
        try {
            const { coins, tokens } = await getBalances(walletId, chainId)
            setBalances((previous) => ({ ...previous, [walletId]: { ...previous[walletId], [chainId]: { coins, tokens, failed: false } } }))
        } catch {
            setBalances((previous) => ({
                ...previous,
                [walletId]: { ...previous[walletId], [chainId]: { ...previous[walletId]?.[chainId], failed: true } },
            }))
        }
    }, [])

    const loadWallet = useCallback((walletId) => Promise.all(
        enabledNetworks(wallets.find((item) => item.id === walletId), networks).map(({ chainId }) => loadChain(walletId, chainId)),
    ), [networks, wallets, loadChain])

    usePolling(async () => {
        if (!openId) return
        const round = rounds.current
        const all = round % SLOW_ROUNDS === 0
        rounds.current += 1
        const due = enabledNetworks(wallets.find((item) => item.id === openId), networks).filter(({ chainId, extra }, index) => {
            const known = latest.current[openId]?.[chainId]
            if (index === 0) return true
            if (extra && !isHeld(known)) return !known || round % EXTRA_ROUNDS === 0
            return extra ? round % SLOW_ROUNDS === 0 : all || isHeld(known)
        })
        await Promise.all(due.map(({ chainId }) => loadChain(openId, chainId)))
    }, FAST, openId ?? '')

    usePolling(async (alive) => {
        for (const walletId of walletIds) {
            if (!alive()) return
            if (walletId === openId) continue
            const known = latest.current[walletId]
            const mine = enabledNetworks(wallets.find((item) => item.id === walletId), networks)
            for (const { chainId, extra } of mine) {
                if (!alive()) return
                if (!known?.[chainId] || isHeld(known[chainId]) || !extra) await loadChain(walletId, chainId)
            }
        }
    }, LIST_EVERY, walletIds.join(','))

    return { balances, loadWallet }
}
