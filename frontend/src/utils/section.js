import { createContext, useEffect, useState } from 'react'

export const SectionContext = createContext({ section: 'chat', openSection: () => {} })

export function keptState() {
    const { section, sectionDepth, walletView, chatOpen, infoOpen, requestsOpen } = window.history.state ?? {}
    const kept = {
        ...(section && { section, sectionDepth, walletView }),
        ...((chatOpen || infoOpen) && { chatOpen: true }),
        ...(requestsOpen && { requestsOpen: true }),
    }
    return Object.keys(kept).length > 0 ? kept : null
}

const lastSection = 'civenth.lastSection'

export function restoreSection() {
    if (location.pathname !== '/' || history.state || localStorage.getItem(lastSection) !== 'wallet') return
    history.replaceState({ section: 'chat', sectionDepth: 0 }, '')
    history.pushState({ section: 'wallet', sectionDepth: 1 }, '')
}

export function useSection() {
    const [section, setSection] = useState(() => window.history.state?.section ?? 'chat')

    useEffect(() => {
        const handlePopState = () => setSection(window.history.state?.section ?? 'chat')
        window.addEventListener('popstate', handlePopState)
        return () => window.removeEventListener('popstate', handlePopState)
    }, [])

    useEffect(() => { localStorage.setItem(lastSection, section) }, [section])

    const openSection = (next) => {
        if (next === section) {
            const depth = window.history.state?.sectionDepth ?? 1
            if (next === 'wallet') {
                const showWallets = () => {
                    history.replaceState({ ...history.state, walletView: null }, '')
                    window.dispatchEvent(new Event('wallet-home'))
                }
                if (depth > 1) {
                    window.addEventListener('popstate', showWallets, { once: true })
                    history.go(1 - depth)
                } else showWallets()
            }
            return
        }
        if (next === 'chat') {
            const depth = window.history.state?.sectionDepth ?? 0
            if (depth > 0) window.history.go(-depth)
            else resetSection()
            return
        }
        window.history.pushState({ section: next, sectionDepth: 1 }, '')
        setSection(next)
    }

    const resetSection = () => {
        window.history.replaceState(null, '')
        setSection('chat')
    }

    return { section, openSection, resetSection }
}
