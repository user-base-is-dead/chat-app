import { useCallback, useEffect, useRef, useState } from 'react'

export function usePullRefresh(section) {
    const [refreshing, setRefreshing] = useState(false)
    const [distance, setDistance] = useState(0)
    const gesture = useRef(null)
    const inFlight = useRef(false)

    const refresh = useCallback(async () => {
        if (inFlight.current) return
        inFlight.current = true
        setRefreshing(true)
        const tasks = []
        window.dispatchEvent(new CustomEvent('civenth-refresh', {
            detail: { section, waitUntil: task => tasks.push(task) },
        }))
        await Promise.allSettled(tasks)
        inFlight.current = false
        setRefreshing(false)
    }, [section])

    useEffect(() => {
        const start = (event) => {
            gesture.current = null
            if (event.touches.length !== 1 || inFlight.current || !(event.target instanceof Element) || event.target.closest('input, textarea, select, button, dialog, [role="dialog"], [role="menu"]')) return
            for (let element = event.target; element && element !== document.body; element = element.parentElement) {
                if (element.scrollTop > 1 && /auto|scroll/.test(getComputedStyle(element).overflowY)) return
            }
            const touch = event.touches[0]
            gesture.current = { x: touch.clientX, y: touch.clientY, pull: 0 }
        }
        const move = (event) => {
            const start = gesture.current
            if (!start || event.touches.length !== 1) return
            const touch = event.touches[0]
            const dy = touch.clientY - start.y
            if (dy < -8 || Math.abs(touch.clientX - start.x) > Math.max(20, dy)) {
                gesture.current = null
                setDistance(0)
                return
            }
            if (dy <= 12 || !event.cancelable) return
            event.preventDefault()
            start.pull = Math.min(80, (dy - 12) * 0.55)
            setDistance(start.pull)
        }
        const end = (event) => {
            const pull = gesture.current?.pull ?? 0
            gesture.current = null
            setDistance(0)
            if (pull >= 56 && event.type === 'touchend') void refresh()
        }
        document.addEventListener('touchstart', start, { passive: true })
        document.addEventListener('touchmove', move, { passive: false })
        document.addEventListener('touchend', end)
        document.addEventListener('touchcancel', end)
        return () => {
            document.removeEventListener('touchstart', start)
            document.removeEventListener('touchmove', move)
            document.removeEventListener('touchend', end)
            document.removeEventListener('touchcancel', end)
        }
    }, [refresh])

    return { refresh, refreshing, distance }
}
