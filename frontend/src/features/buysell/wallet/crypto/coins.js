import list from './coins.json'
import names from './coinNames.json'
import { isListedId, listedToken } from './listed'

const order = Object.keys(names)
const byChain = new Map()
const contractsByChain = new Map()

for (const coin of list) {
    if (!byChain.has(coin.chainId)) byChain.set(coin.chainId, new Map())
    if (!contractsByChain.has(coin.chainId)) contractsByChain.set(coin.chainId, new Set())
    const chain = byChain.get(coin.chainId)
    if (!chain.has(coin.symbol)) chain.set(coin.symbol, coin)
    contractsByChain.get(coin.chainId).add(coin.contract.toLowerCase())
}

export function coinOf(chainId, symbol) {
    if (isListedId(symbol)) {
        const token = listedToken(symbol)
        return token?.chainId === chainId ? { chainId, symbol, contract: token.contract, decimals: token.decimals } : null
    }
    return byChain.get(chainId)?.get(symbol) ?? null
}

export function labelOf(symbol) {
    return isListedId(symbol) ? listedToken(symbol)?.symbol ?? 'Token' : symbol
}

export function coinName(symbol) {
    if (isListedId(symbol)) return listedToken(symbol)?.name ?? 'Token'
    return names[symbol] ?? symbol
}

const wrappedOnBnb = new Set(['BTCB', 'SOL', 'XRP', 'DOGE', 'TRX', 'LTC', 'ADA', 'DOT', 'BCH', 'ATOM', 'ETC', 'FIL'])

export function isWrapped(symbol, chainId) {
    return chainId === 56 && wrappedOnBnb.has(symbol)
}

export function symbolsOn(networks) {
    const ids = new Set(networks.map((network) => network.chainId))
    const found = new Set(list.filter((coin) => ids.has(coin.chainId)).map((coin) => coin.symbol))
    return order.filter((symbol) => found.has(symbol))
}

export function networksOf(symbol, networks) {
    if (isListedId(symbol)) {
        const token = listedToken(symbol)
        return networks.filter((network) => network.chainId === token?.chainId)
    }
    return networks.filter((network) => coinOf(network.chainId, symbol))
}

export function isCoinContract(chainId, address) {
    const wanted = address.toLowerCase()
    return contractsByChain.get(chainId)?.has(wanted) ?? false
}
