import { useEffect, useRef } from 'react'

export function usePolling(task, every, key = '') {
    const latest = useRef(task)

    useEffect(() => {
        latest.current = task
    })

    useEffect(() => {
        let active = true
        let timer = null
        let generation = 0
        const visible = () => document.visibilityState === 'visible' && window.WalletHost?.active?.() !== false
        const run = async () => {
            if (!active || !visible()) return
            const current = generation
            const startedAt = Date.now()
            try {
                await latest.current(() => active && generation === current && visible())
            } catch {
                if (!active) return
            }
            if (active && generation === current && visible()) timer = setTimeout(run, Math.max(every - (Date.now() - startedAt), 500))
        }
        const visibility = () => {
            generation += 1
            clearTimeout(timer)
            if (visible()) run()
        }
        document.addEventListener('visibilitychange', visibility)
        window.addEventListener('wallet-visibility', visibility)
        run()
        return () => {
            active = false
            clearTimeout(timer)
            document.removeEventListener('visibilitychange', visibility)
            window.removeEventListener('wallet-visibility', visibility)
        }
    }, [every, key])
}
