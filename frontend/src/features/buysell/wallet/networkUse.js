const HALF_LIFE = 14 * 24 * 60 * 60 * 1000
const popular = [56, 1, 1000001950, 8453, 42161, 137, 1000005010, 1000000000, 10, 43114]

function keyOf(walletId) {
    return `civenth.networkUse.${walletId}`
}

function faded({ score, at }, now) {
    return score * 0.5 ** (Math.max(0, now - at) / HALF_LIFE)
}

function read(walletId) {
    try {
        const saved = JSON.parse(localStorage.getItem(keyOf(walletId)))
        return Object.fromEntries(Object.entries(saved ?? {}).filter(([, use]) => use && use.score > 0 && Number.isFinite(use.at)))
    } catch {
        return {}
    }
}

export function noteUse(walletId, chainIds, weight) {
    const now = Date.now()
    const uses = read(walletId)
    for (const chainId of new Set(chainIds)) {
        uses[chainId] = { score: (uses[chainId] ? faded(uses[chainId], now) : 0) + weight, at: now }
    }
    try {
        localStorage.setItem(keyOf(walletId), JSON.stringify(uses))
    } catch {
        return
    }
}

export function usesOf(walletId) {
    const now = Date.now()
    return Object.fromEntries(Object.entries(read(walletId)).map(([chainId, use]) => [chainId, faded(use, now)]))
}

function popularRank({ chainId }) {
    const place = popular.indexOf(chainId)
    return place < 0 ? popular.length : place
}

export function rankNetworks(networks, uses, values) {
    const score = ({ chainId }) => (uses[chainId] ?? 0) + (values[chainId] > 0 ? 1 : 0)
    return [...networks].sort((a, b) => score(b) - score(a)
        || (values[b.chainId] ?? 0) - (values[a.chainId] ?? 0)
        || popularRank(a) - popularRank(b)
        || a.name.localeCompare(b.name))
}

export function groupNetworks(ranked, uses, values, most) {
    const own = ranked.filter(({ chainId }) => uses[chainId] > 0 || values[chainId] > 0).slice(0, most)
    const rest = ranked.filter((network) => !own.includes(network))
    const known = rest.filter((network) => popularRank(network) < popular.length).sort((a, b) => popularRank(a) - popularRank(b))
    const others = rest.filter((network) => !known.includes(network)).sort((a, b) => a.name.localeCompare(b.name))
    return [['Your networks', own], ['Popular networks', known], ['All other networks', others]].filter(([, list]) => list.length)
}
