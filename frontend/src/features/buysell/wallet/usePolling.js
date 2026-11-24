import { useEffect, useRef } from 'react'

export function usePolling(task, every, key = '') {
    const latest = useRef(task)

    useEffect(() => {
        latest.current = task
    })

    useEffect(() => {
        let active = true
        let timer = null
        const run = async () => {
            const startedAt = Date.now()
            if (document.visibilityState === 'visible') {
                try {
                    await latest.current(() => active)
                } catch {
                    if (!active) return
                }
            }
            if (active) timer = setTimeout(run, Math.max(every - (Date.now() - startedAt), 500))
        }
        run()
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [every, key])
}
