import { useEffect, useState } from 'react'
import { getTokenLogo } from './api/wallets'
import { isListedId } from './crypto/listed'

const loaded = new Map()
const waiting = new Map()

function load(id) {
    if (!waiting.has(id)) {
        waiting.set(id, getTokenLogo(id).then(({ image }) => {
            loaded.set(id, image)
            return image
        }).catch(() => '').finally(() => waiting.delete(id)))
    }
    return waiting.get(id)
}

export function useTokenLogo(symbol) {
    const wanted = isListedId(symbol) && !loaded.has(symbol)
    const [, setReady] = useState('')

    useEffect(() => {
        if (!wanted) return
        let active = true
        load(symbol).then(() => active && setReady(symbol))
        return () => {
            active = false
        }
    }, [symbol, wanted])

    return loaded.get(symbol) ?? ''
}
