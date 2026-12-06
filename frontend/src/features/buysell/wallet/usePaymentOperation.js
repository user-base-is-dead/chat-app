import { useEffect, useRef } from 'react'

export function usePaymentOperation() {
    const running = useRef(false)
    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
    }, [])

    return {
        async run(action) {
            if (running.current) return
            running.current = true
            try {
                await action()
            } finally {
                running.current = false
            }
        },
        ensureActive() {
            if (!mounted.current) throw new Error('The payment screen was closed before submission.')
        },
        isActive: () => mounted.current,
    }
}
