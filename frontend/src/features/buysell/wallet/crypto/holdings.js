import { fullAmount, toNumber } from './amounts'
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

export function exactHoldings(holdings) {
    const decimals = Math.max(0, ...holdings.map(item => item.decimals))
    const total = holdings.reduce((sum, item) => sum + (item.amount ?? 0n) * 10n ** BigInt(decimals - item.decimals), 0n)
    return fullAmount(total, decimals)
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

export function dayChange(balances, symbols, networks, prices, series) {
    if (!isLoaded(balances)) return null
    let now = 0
    let before = 0
    for (const symbol of new Set(symbols)) {
        const total = totalOf(balances, symbol, networks)
        if (!(total > 0)) continue
        const price = prices[symbol]?.price
        const old = series[symbol]?.[0]?.price
        if (price == null || old == null) return null
        now += total * price
        before += total * old
    }
    return { amount: now - before, percent: before > 0 ? ((now - before) / before) * 100 : 0 }
}
