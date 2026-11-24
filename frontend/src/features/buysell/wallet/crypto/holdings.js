import { toNumber } from './amounts'
import { coinOf, networksOf } from './coins'
import { isListedId } from './listed'

export function amountOn(balances, chainId, symbol) {
    return balances?.[chainId]?.coins?.[symbol] ?? null
}

export function holdingsOf(balances, symbol, networks) {
    return networksOf(symbol, networks).map((network) => {
        const { decimals } = coinOf(network.chainId, symbol)
        const amount = amountOn(balances, network.chainId, symbol)
        return { network, decimals, amount, number: amount === null ? 0 : toNumber(amount, decimals), known: amount !== null }
    })
}

export function totalOf(balances, symbol, networks) {
    return holdingsOf(balances, symbol, networks).reduce((sum, item) => sum + item.number, 0)
}

export function isLoaded(balances) {
    return Boolean(balances) && Object.values(balances).some((chain) => chain.coins)
}

export function listedHeld(balances) {
    return [...new Set(Object.values(balances ?? {}).flatMap((chain) => Object.keys(chain.coins ?? {}).filter(isListedId)))]
}

export function heldSymbols(balances, symbols, networks) {
    return symbols.filter((symbol) => holdingsOf(balances, symbol, networks).some((item) => item.amount > 0n))
}

export function isPartial(balances, symbols, networks, prices) {
    if (networks.some((network) => !balances?.[network.chainId]?.coins || balances[network.chainId].failed)) return true
    return symbols.some((symbol) => holdingsOf(balances, symbol, networks).some((item) => !item.known)
        || (totalOf(balances, symbol, networks) > 0 && !Number.isFinite(prices[symbol]?.price)))
}

export function totalDollars(balances, symbols, networks, prices) {
    if (!isLoaded(balances)) return null
    return [...new Set(symbols)].reduce((sum, symbol) => {
        const total = totalOf(balances, symbol, networks)
        return total > 0 ? sum + total * (prices[symbol]?.price ?? 0) : sum
    }, 0)
}

function stepsOf(changes, symbol) {
    return changes
        .filter((change) => change.asset === symbol)
        .map((change) => {
            const coin = coinOf(change.chainId, symbol)
            return { at: change.at, amount: coin ? toNumber(BigInt(change.amount), coin.decimals) : 0 }
        })
        .sort((a, b) => b.at - a.at)
}

export function holdingPoints({ balances, changes, series, symbols, networks, since, now }) {
    const base = Object.values(series).sort((a, b) => b.length - a.length)[0] ?? []
    if (!isLoaded(balances) || base.length === 0) return []
    const from = Math.max(base[0].at, since)
    const times = new Set([from, now])
    for (const point of base) if (point.at > from && point.at < now) times.add(point.at)
    for (const change of changes) {
        if (change.at <= from || change.at > now) continue
        times.add(change.at - 1)
        times.add(change.at)
    }
    const sorted = [...times].sort((a, b) => b - a)
    const values = new Array(sorted.length).fill(0)

    for (const symbol of symbols) {
        const points = series[symbol]
        if (!points?.length) continue
        const steps = stepsOf(changes, symbol)
        let held = totalOf(balances, symbol, networks)
        let step = 0
        let index = points.length - 1
        sorted.forEach((at, i) => {
            while (step < steps.length && steps[step].at > at) {
                held -= steps[step].amount
                step += 1
            }
            while (index > 0 && points[index].at > at) index -= 1
            values[i] += Math.max(held, 0) * points[index].price
        })
    }
    return sorted.map((at, i) => ({ at, value: values[i] })).reverse()
}
