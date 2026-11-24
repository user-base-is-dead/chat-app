const keyOf = (userId) => `place:${userId}`

export function readPlace(userId) {
    try {
        return JSON.parse(sessionStorage.getItem(keyOf(userId))) ?? {}
    } catch {
        return {}
    }
}

export function savePlace(userId, changes) {
    try {
        sessionStorage.setItem(keyOf(userId), JSON.stringify({ ...readPlace(userId), ...changes }))
    } catch {
        return
    }
}
