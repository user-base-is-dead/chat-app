import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { findGasAmount } from './crypto/gasSwap'
import { enginesFor, previewRoute, quoteRoute } from './crypto/routes'

export function useGasSwap({ enabled, target, wallet, from, to, coins, allowed, slippage }) {
    const [result, setResult] = useState(null)
    const [revision, setRevision] = useState(0)
    const key = target && from && to ? [wallet.id, from.network.chainId, from.symbol, to.network.chainId, to.symbol, slippage, target.required, target.fee, target.value, target.at].join('|') : ''
    const ready = Boolean(key && allowed && typeof from?.amount === 'bigint' && typeof coins?.[from.network.native] === 'bigint')
    const runKey = enabled && ready ? key : ''
    const latest = useRef(null)

    useLayoutEffect(() => {
        latest.current = { runKey, target, wallet, from, to, coins, allowed, slippage }
    })

    useEffect(() => {
        if (!runKey) return
        let active = true
        const current = latest.current
        const isActive = () => active && latest.current.runKey === runKey
        const order = { wallet: current.wallet, from: current.from, to: current.to, coins: current.coins, slippage: current.slippage }
        const engines = enginesFor(current.allowed, current.from, current.to)
        const calculate = async () => {
            try {
                if (current.from.network.chainId !== current.to.network.chainId || current.to.symbol !== current.to.network.native || current.from.symbol === current.from.network.native || !engines.length) {
                    throw new Error('Choose a supported token-to-native swap on this payment’s network.')
                }
                const calculated = await findGasAmount({
                    target: current.target,
                    have: current.from.amount,
                    nativeHave: current.coins[current.from.network.native],
                    decimals: current.from.decimals,
                    isActive,
                    quote: (amount) => quoteRoute({ ...order, amount }, engines),
                    fees: async (amount, quote) => {
                        try {
                            return await previewRoute({ ...order, amount, quote })
                        } catch (error) {
                            if (error.code !== 'need_native' || typeof error.fee !== 'bigint') throw error
                            return error.fees ?? { permission: 0n, count: 0, action: error.fee, total: error.fee }
                        }
                    },
                })
                if (isActive()) setResult({ key: runKey, revision, ...calculated })
            } catch (error) {
                if (isActive()) setResult({ key: runKey, revision, error: error.message })
            }
        }
        void calculate()
        return () => { active = false }
    }, [runKey, revision])

    const known = result?.key === key && result.revision === revision
    return {
        ...(known ? result : {}),
        busy: Boolean(enabled && (!ready || !known)),
        recalculate: () => setRevision(value => value + 1),
    }
}
