import { useState } from 'react'
import { getLivePrices, getPrices, getTokenPrices } from './api/wallets'
import { usePolling } from './usePolling'

const LIVE_EVERY = 3000
const SERIES_EVERY = 60000
const KEPT_TICKS = { '1h': 120, '1d': 120, '1w': 1, '1m': 1, all: 1 }
const RANGE_EVERY = { '1h': 30000, '1d': 60000, '1w': 300000, '1m': 600000, all: 3600000 }

export function useLivePrices() {
    const [prices, setPrices] = useState({})
    usePolling(async (alive) => {
        const next = await getLivePrices()
        if (alive()) setPrices((previous) => ({ ...previous, ...next }))
    }, LIVE_EVERY)
    return prices
}

const TOKENS_EVERY = 60000

export function useTokenPrices(ids) {
    const [prices, setPrices] = useState({})
    const key = ids.join(',')
    usePolling(async (alive) => {
        if (ids.length === 0) return
        const next = await getTokenPrices(ids.slice(0, 60))
        if (alive()) setPrices((previous) => ({ ...previous, ...next }))
    }, TOKENS_EVERY, key)
    return prices
}

export function useDaySeries(symbols, prices) {
    const [series, setSeries] = useState({})
    const key = symbols.join(',')
    usePolling(async (alive) => {
        for (const symbol of symbols) {
            const { points } = await getPrices(symbol, '1d')
            if (!alive()) return
            setSeries((previous) => ({ ...previous, [symbol]: points }))
        }
    }, SERIES_EVERY, key)

    const live = {}
    for (const symbol of symbols) {
        const points = series[symbol]
        if (!points) continue
        const now = prices[symbol]
        live[symbol] = now && now.at > (points.at(-1)?.at ?? 0) ? [...points, now] : points
    }
    return live
}

export function useRange(symbol, range, live) {
    const key = `${symbol} ${range}`
    const [data, setData] = useState({ key: '', points: [] })
    const [ticks, setTicks] = useState({ key: '', list: [] })

    usePolling(async (alive) => {
        const { points } = await getPrices(symbol, range)
        if (alive()) setData({ key, points })
    }, RANGE_EVERY[range], key)

    const lastTick = ticks.key === key ? ticks.list.at(-1) : null
    if (live && (ticks.key !== key || live.at > lastTick.at)) {
        const kept = ticks.key === key ? ticks.list : []
        setTicks({ key, list: [...kept, live].slice(-KEPT_TICKS[range]) })
    }

    const ready = data.key === key
    const closedAt = ready ? data.points.at(-1)?.at ?? 0 : 0
    const recent = ticks.key === key ? ticks.list.filter((tick) => tick.at > closedAt) : []
    return { points: ready ? [...data.points, ...recent] : [], ready }
}
