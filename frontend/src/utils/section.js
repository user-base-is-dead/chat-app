import { createContext, useEffect, useState } from 'react'

export const SectionContext = createContext({ section: 'chat', openSection: () => {} })

export function keptState() {
    const { section, sectionDepth, walletView, walletTrail, chatOpen, infoOpen, requestsOpen } = window.history.state ?? {}
    const kept = {
        ...(section && { section, sectionDepth, walletView, walletTrail }),
        ...((chatOpen || infoOpen) && { chatOpen: true }),
        ...(requestsOpen && { requestsOpen: true }),
    }
    return Object.keys(kept).length > 0 ? kept : null
}

const sections = new Set(['chat', 'wallet', 'market'])
const remembered = new Map()

const readSection = () => sections.has(window.history.state?.section) ? window.history.state.section : 'chat'

export function restoreSection() {
    if (location.pathname !== '/') return
    const navigation = performance.getEntriesByType('navigation')[0]?.type
    if ((navigation === 'reload' || navigation === 'back_forward') && sections.has(history.state?.section)) return
    history.replaceState({ section: 'chat', sectionDepth: 0 }, '')
}

export function useSection() {
    const [section, setSection] = useState(readSection)

    useEffect(() => {
        const handlePopState = () => {
            if (window.history.state?.walletGuard) {
                window.history.go(1)
                return
            }
            setSection(readSection())
        }
        window.addEventListener('popstate', handlePopState)
        return () => window.removeEventListener('popstate', handlePopState)
    }, [])

    const openSection = (next) => {
        if (!sections.has(next) || next === section) return
        remembered.set(section, window.history.state ?? {})
        const saved = remembered.get(next) ?? {}
        if (next === 'wallet') {
            const trail = saved.walletTrail?.length ? saved.walletTrail : saved.walletView ? [null, saved.walletView] : [null]
            window.history.pushState({ section: next, sectionDepth: 1, walletGuard: true }, '')
            trail.forEach((walletView, index) => {
                window.history.pushState({ ...saved, section: next, sectionDepth: index + 1, walletView, walletTrail: trail.slice(0, index + 1) }, '')
            })
        } else {
            window.history.pushState({ ...saved, section: next, sectionDepth: next === 'chat' ? 0 : 1 }, '')
        }
        setSection(next)
    }

    const resetSection = () => {
        remembered.clear()
        window.history.replaceState({ section: 'chat', sectionDepth: 0 }, '')
        setSection('chat')
    }

    return { section, openSection, resetSection }
}
