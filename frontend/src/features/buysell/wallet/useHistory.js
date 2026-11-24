import { useEffect, useState } from 'react'
import { getActivity } from './api/wallets'

const REFRESH_EVERY = 4000
const EMPTY = { key: '', items: [], more: false }

export function useHistory(walletId, { from, to, direction, asset }) {
    const key = [walletId, from, to, direction, asset].join('|')
    const [data, setData] = useState(EMPTY)
    const [older, setOlder] = useState({ key: '', items: [], more: false })
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')

    useEffect(() => {
        let active = true
        let timer = null

        const run = async () => {
            if (document.visibilityState === 'visible') {
                try {
                    const page = await getActivity(walletId, { from, to, direction, asset })
                    if (!active) return
                    setData({ key, items: page.items, more: page.more })
                    setError('')
                } catch (err) {
                    if (!active) return
                    setError(err.message)
                }
            }
            if (active) timer = setTimeout(run, REFRESH_EVERY)
        }
        run()
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [key, walletId, from, to, direction, asset])

    const ready = data.key === key
    const first = ready ? data.items : []
    const known = new Set(first.map((item) => item.id))
    const hasOlder = older.key === key
    const items = [...first, ...(hasOlder ? older.items.filter((item) => !known.has(item.id)) : [])]
    const more = hasOlder ? older.more : ready && data.more

    const loadMore = async () => {
        if (busy || items.length === 0) return
        setBusy(true)
        try {
            const next = await getActivity(walletId, { from, to: items.at(-1).createdAt, direction, asset })
            const seen = new Set(items.map((item) => item.id))
            const added = next.items.filter((item) => !seen.has(item.id))
            setOlder((previous) => ({
                key,
                items: [...(previous.key === key ? previous.items : []), ...added],
                more: next.more && added.length > 0,
            }))
        } catch (err) {
            setError(err.message)
        } finally {
            setBusy(false)
        }
    }

    return { items, more, ready, busy, error, loadMore }
}
