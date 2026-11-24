const known = new Map()

export function rememberTokens(tokens) {
    for (const token of tokens ?? []) if (!known.has(token.id)) known.set(token.id, token)
}

export function isListedId(symbol) {
    return symbol.includes('~')
}

export function listedToken(symbol) {
    return known.get(symbol) ?? null
}
