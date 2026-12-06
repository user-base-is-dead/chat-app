import { useCallback, useEffect, useState } from 'react'
import { getActivity } from './api/wallets'

const REFRESH_EVERY = 4000
const EMPTY = { first: null, older: null, busy: false, error: '' }

export function useHistory(walletId, { from, to, direction, asset, kind }) {
    const key = [walletId, from, to, direction, asset, kind].join('|')
    const [histories, setHistories] = useState({})
    const history = histories[key] ?? EMPTY
    const update = useCallback((patch) => setHistories(previous => ({
        ...previous,
        [key]: { ...previous[key], ...patch },
    })), [key])

    useEffect(() => {
        let active = true
        let timer = null

        const fetchFirst = async () => {
            if (document.visibilityState !== 'visible') return
            try {
                const page = await getActivity(walletId, { from, to, direction, asset, kind })
                if (active) update({ first: { items: page.items, more: page.more }, error: '' })
            } catch (err) {
                if (active) update({ error: err.message })
            }
        }

        let request = null
        const run = () => {
            if (request) return request
            clearTimeout(timer)
            request = fetchFirst().finally(() => {
                request = null
                if (active) timer = setTimeout(run, REFRESH_EVERY)
            })
            return request
        }
        const onRefresh = event => {
            if (event.detail.section === 'wallet') event.detail.waitUntil(run())
        }
        window.addEventListener('civenth-refresh', onRefresh)
        run()
        return () => {
            active = false
            clearTimeout(timer)
            window.removeEventListener('civenth-refresh', onRefresh)
        }
    }, [update, walletId, from, to, direction, asset, kind])

    const ready = Boolean(history.first)
    const first = history.first?.items ?? []
    const known = new Set(first.map(item => item.id))
    const items = [...first, ...(history.older?.items.filter(item => !known.has(item.id)) ?? [])]
    const more = history.older?.more ?? history.first?.more ?? false

    const loadMore = async () => {
        if (history.busy || !more || !items.length) return
        update({ busy: true, error: '' })
        try {
            const last = items.at(-1)
            const next = await getActivity(walletId, { from, to, beforeAt: last.createdAt, beforeId: last.id, direction, asset, kind })
            const seen = new Set(items.map(item => item.id))
            const added = next.items.filter(item => !seen.has(item.id))
            update({
                older: {
                    items: [...(history.older?.items ?? []), ...added],
                    more: next.more && added.length > 0,
                },
            })
        } catch (err) {
            update({ error: err.message })
        } finally {
            update({ busy: false })
        }
    }

    return { items, more, ready, busy: history.busy, error: history.error, loadMore }
}
