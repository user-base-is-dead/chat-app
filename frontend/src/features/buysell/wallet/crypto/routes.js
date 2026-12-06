import { leastArriving, previewBridge, quoteBridge, runBridge } from './bridge'
import { previewLifi, quoteLifi, runLifi } from './lifi'
import { previewSwap, quoteSwap, runSwap, surelyOut } from './swap'
import { previewThor, quoteThor, runThor } from './thor'

const TRON = 1000001950

export const services = { kyber: 'KyberSwap', across: 'Across', lifi: 'LI.FI', thor: 'THORChain' }

export function canStart(allowed, network) {
    if (network.chainId === TRON) return Boolean(allowed.routes.thor?.[TRON])
    return network.kind === 'evm' && (allowed.networks.includes(network.chainId) || Boolean(allowed.routes.lifi?.[network.chainId]))
}

export function enginesFor(allowed, from, to) {
    const a = from.network.chainId
    const b = to.network.chainId
    if (a === b && from.symbol === to.symbol) return []
    const has = (table, chainId, symbol) => Boolean(table?.[chainId]?.includes(symbol))
    const thor = a === TRON && has(allowed.routes.thor, a, from.symbol) && has(allowed.routes.thor, b, to.symbol)
    if (a === b) return a === TRON ? (thor ? ['thor'] : []) : allowed.networks.includes(a) ? ['kyber'] : []
    const found = []
    if (from.symbol === 'USDT' && to.symbol === 'USDT' && allowed.between.from.includes(a) && allowed.between.to.includes(b)) found.push('across')
    if (from.network.kind === 'evm' && allowed.routes.lifi?.[a] && has(allowed.routes.lifi, b, to.symbol)) found.push('lifi')
    if (thor) found.push('thor')
    return found
}

const quoters = {
    async kyber({ wallet, from, to, amount, slippage }) {
        const raw = await quoteSwap({ wallet, network: from.network, from: from.symbol, to: to.symbol, amount })
        return { raw, amountOut: raw.amountOut, least: surelyOut(raw.amountOut, slippage), seconds: 15 }
    },
    async across({ wallet, from, to, amount }) {
        const raw = await quoteBridge({ walletId: wallet.id, from: from.network.chainId, to: to.network.chainId, amount })
        return { raw, amountOut: raw.amountOut, least: leastArriving(raw.amountOut), seconds: raw.seconds }
    },
    async lifi(order) {
        const raw = await quoteLifi(order)
        return { raw, amountOut: raw.amountOut, least: raw.least, seconds: raw.seconds }
    },
    async thor(order) {
        const raw = await quoteThor(order)
        return { raw, amountOut: raw.amountOut, least: raw.least, seconds: raw.seconds }
    },
}

export async function quoteRoute(order, engines) {
    const tried = await Promise.allSettled(engines.map(async (engine) => ({ engine, at: Date.now(), ...await quoters[engine](order) })))
    const good = tried.filter((item) => item.status === 'fulfilled').map((item) => item.value)
    if (good.length === 0) throw (tried.find((item) => item.reason?.code === 'no_route') ?? tried[0]).reason
    return good.reduce((best, item) => (item.amountOut > best.amountOut ? item : best))
}

export function previewRoute({ wallet, from, to, coins, amount, quote, slippage }) {
    const shared = { wallet, coins, amount, quote: quote.raw }
    if (quote.engine === 'kyber') return previewSwap({ ...shared, network: from.network, from: from.symbol, to: to.symbol, slippage })
    if (quote.engine === 'across') return previewBridge({ ...shared, from: from.network, to: to.network })
    return (quote.engine === 'lifi' ? previewLifi : previewThor)({ ...shared, from, to })
}

export function runRoute({ wallet, from, to, coins, amount, quote, fees, slippage, phrase, onStep, ensureActive }) {
    const shared = { wallet, coins, amount, fees, phrase, onStep, ensureActive }
    if (quote.engine === 'kyber') return runSwap({ ...shared, network: from.network, from: from.symbol, to: to.symbol, quote: quote.raw, slippage })
    if (quote.engine === 'across') return runBridge({ ...shared, from: from.network, to: to.network, shown: quote.raw })
    return (quote.engine === 'lifi' ? runLifi : runThor)({ ...shared, from, to, quote: quote.raw })
}
