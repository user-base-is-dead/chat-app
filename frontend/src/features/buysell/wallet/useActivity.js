import { useState } from 'react'
import { getActivity } from './api/wallets'
import { usePolling } from './usePolling'

const EVERY = 4000

export function useActivity(walletId) {
    const [data, setData] = useState({ walletId: '', changes: [] })
    usePolling(async (alive) => {
        const next = await getActivity(walletId)
        if (alive()) setData({ walletId, changes: next.changes })
    }, EVERY, walletId)
    return data.walletId === walletId ? data.changes : []
}
