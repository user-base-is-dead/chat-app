import { useEffect, useState } from 'react'
import { getMarks, setMark } from './api/wallets'

const NONE = {}

export function useMarks(walletId) {
    const [data, setData] = useState({ walletId: '', marks: NONE })

    useEffect(() => {
        if (!walletId) return
        let active = true
        getMarks(walletId).then(({ marks }) => active && setData({ walletId, marks })).catch(() => {})
        return () => {
            active = false
        }
    }, [walletId])

    const change = async (asset, mark) => {
        const { marks } = await setMark(walletId, asset, mark)
        setData({ walletId, marks })
    }

    return { marks: data.walletId === walletId ? data.marks : NONE, change }
}
