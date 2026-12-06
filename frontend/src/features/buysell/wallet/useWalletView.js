import { useEffect, useState } from 'react'

const home = { screen: 'home', list: 'active', walletId: null }

function readView() {
    return window.history.state?.walletView ?? home
}

function trailOf(view) {
    return window.history.state?.walletTrail?.map((item) => item ?? home) ?? (view.screen === 'home' ? [home] : [home, view])
}

function saveView() {
    const { walletView, walletTrail } = window.history.state ?? {}
    window.WalletHost?.saveView?.(JSON.stringify({ walletView, walletTrail }))
}

let pendingRoot = null

function settled(view) {
    const rest = { ...view }
    delete rest.sendDraft
    delete rest.swapPreset
    return rest
}

function setRoot(next) {
    window.history.replaceState({ ...window.history.state, walletView: next, walletTrail: [next] }, '')
    saveView()
}

export function useWalletView() {
    const [view, setView] = useState(readView)

    useEffect(() => {
        const handlePopState = () => {
            if (!window.WalletHost && window.history.state?.section !== 'wallet') return
            if (window.history.state?.walletGuard) return
            if (pendingRoot) {
                setRoot(pendingRoot)
                pendingRoot = null
            }
            setView(readView())
            saveView()
        }
        const escape = (event) => {
            if (event.key !== 'Escape' || event.repeat || event.defaultPrevented || document.querySelector('dialog[open], [aria-modal="true"], [role="menu"]')) return
            if ((window.history.state?.sectionDepth ?? 0) < 2) return
            event.preventDefault()
            window.history.back()
        }
        window.addEventListener('popstate', handlePopState)
        window.addEventListener('wallet-home', handlePopState)
        window.addEventListener('keydown', escape)
        saveView()
        return () => {
            window.removeEventListener('popstate', handlePopState)
            window.removeEventListener('wallet-home', handlePopState)
            window.removeEventListener('keydown', escape)
        }
    }, [])

    const open = (changes, keep) => {
        const trail = trailOf(view)
        if (keep) {
            const current = { ...view, ...keep }
            trail[trail.length - 1] = current
            window.history.replaceState({ ...window.history.state, walletView: current, walletTrail: trail }, '')
        }
        const next = { ...settled(view), ...changes }
        const walletTrail = [...trail, next]
        window.history.pushState({ ...window.history.state, walletView: next, walletTrail, sectionDepth: walletTrail.length }, '')
        saveView()
        setView(next)
    }

    const replace = (changes) => {
        const next = { ...settled(view), ...changes }
        const walletTrail = [...trailOf(view).slice(0, -1), next]
        window.history.replaceState({ ...window.history.state, walletView: next, walletTrail }, '')
        saveView()
        setView(next)
    }

    const root = (changes) => {
        const next = { ...home, ...changes }
        const steps = trailOf(view).length - 1
        if (steps > 0) {
            pendingRoot = next
            window.history.go(-steps)
            return
        }
        setRoot(next)
        setView(next)
    }

    const back = () => window.history.back()

    return { view, open, replace, root, back }
}
