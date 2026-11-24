import { useEffect, useState } from 'react'

const home = { screen: 'home', list: 'active', walletId: null }

function readView() {
    return window.history.state?.walletView ?? home
}

export function useWalletView() {
    const [view, setView] = useState(readView)

    useEffect(() => {
        const handlePopState = () => setView(readView())
        window.addEventListener('popstate', handlePopState)
        window.addEventListener('wallet-home', handlePopState)
        return () => {
            window.removeEventListener('popstate', handlePopState)
            window.removeEventListener('wallet-home', handlePopState)
        }
    }, [])

    const open = (changes) => {
        const next = { ...view, ...changes }
        const depth = (window.history.state?.sectionDepth ?? 1) + 1
        window.history.pushState({ ...window.history.state, walletView: next, sectionDepth: depth }, '')
        setView(next)
    }

    const replace = (changes) => {
        const next = { ...view, ...changes }
        window.history.replaceState({ ...window.history.state, walletView: next }, '')
        setView(next)
    }

    const back = () => window.history.back()

    return { view, open, replace, back }
}
