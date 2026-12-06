import { useEffect, useRef, useState } from 'react'
import styles from './NetworkPicker.module.css'
import ChevronIcon from '../../../../components/Icons/ChevronIcon'

const FEW = 8

function Option({ option, active, hint, onClick }) {
    return (
        <button type="button" role="radio" tabIndex={active ? 0 : -1} aria-checked={active} className={active ? `${styles.option} ${styles.active}` : styles.option} onClick={onClick}>
            {option.icon}
            <span className={styles.name}>{option.label}</span>
            {hint && <span className={styles.hint}>{hint}</span>}
        </button>
    )
}

function ChoicePicker({ options: items, chosen, onChoose, open, label, className = '' }) {
    const [opened, setOpened] = useState(false)
    const [query, setQuery] = useState('')
    const root = useRef(null)
    const trigger = useRef(null)
    const needle = query.trim().toLowerCase()
    const shown = items.filter((option) => !needle || option.label.toLowerCase().includes(needle) || (option.search ?? '').toLowerCase().includes(needle))
    const current = items.find((option) => option.value === chosen)
    const single = items.length === 1

    const close = () => {
        setOpened(false)
        setQuery('')
        trigger.current?.focus({ preventScroll: true })
    }

    const focusOption = (option) => {
        if (!option) return
        option.focus({ preventScroll: true })
        const list = option.parentElement
        if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop
        else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight
    }

    useEffect(() => {
        if (!opened) return
        focusOption(root.current?.querySelector('[aria-checked="true"]') ?? root.current?.querySelector('[role="radio"]'))
        const escape = (event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            event.stopImmediatePropagation()
            setOpened(false)
            setQuery('')
            trigger.current?.focus({ preventScroll: true })
        }
        document.addEventListener('keydown', escape, true)
        const outside = (event) => {
            if (root.current?.contains(event.target)) return
            setOpened(false)
            setQuery('')
        }
        document.addEventListener('pointerdown', outside)
        return () => {
            document.removeEventListener('keydown', escape, true)
            document.removeEventListener('pointerdown', outside)
        }
    }, [opened])

    useEffect(() => {
        if (!opened && !open) return
        const container = root.current
        const wheel = (event) => {
            const list = container.querySelector('[role="radiogroup"]')
            if (!list || event.ctrlKey || !event.deltaY) return
            event.preventDefault()
            list.scrollTop += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? list.clientHeight : 1)
        }
        const headers = [...container.querySelectorAll('input, button[aria-expanded], [role="radiogroup"] + p')]
        headers.forEach((element) => element.addEventListener('wheel', wheel, { passive: false }))
        return () => headers.forEach((element) => element.removeEventListener('wheel', wheel))
    }, [opened, open, items.length, shown.length])

    const navigate = (event) => {
        if (event.key === 'Enter' && event.target.tagName === 'INPUT') {
            event.preventDefault()
            event.stopPropagation()
            if (shown.length > 0) choose(shown[0].value)
            return
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        if (!open && !opened) { setOpened(true); return }
        const options = [...root.current.querySelectorAll('[role="radio"]')]
        const currentIndex = options.indexOf(document.activeElement)
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
            : currentIndex < 0 ? (event.key === 'ArrowUp' ? options.length - 1 : 0)
                : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
        focusOption(options[index])
    }

    const choose = (value) => {
        close()
        onChoose(value)
    }

    return (
        <div ref={root} className={`${styles.picker} ${className}`} onKeyDown={navigate}>
            {!open && current && (
                <button ref={trigger} type="button" className={styles.current} aria-label={`${label}: ${current.label}`} aria-expanded={opened} disabled={single} onClick={() => opened ? close() : setOpened(true)}>
                    {current.icon}
                    <span className={styles.name}>{current.label}</span>
                    {current.hint && <span className={styles.hint}>{current.hint}</span>}
                    {!single && <span className={opened ? `${styles.chevron} ${styles.turned}` : styles.chevron}><ChevronIcon /></span>}
                </button>
            )}
            {(open || opened) && (
                <div className={styles.panel}>
                    {items.length > FEW && <input className={styles.search} type="text" value={query} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label.toLowerCase()}`} onChange={(e) => setQuery(e.target.value)} />}
                    <div className={`${styles.options} ${styles.short}`} role="radiogroup" aria-label={label}>
                        {shown.map((option) => <Option key={option.value} option={option} active={option.value === chosen} hint={option.hint} onClick={() => choose(option.value)} />)}
                    </div>
                    {shown.length === 0 && <p className={styles.empty}>Nothing found</p>}
                </div>
            )}
        </div>
    )
}

export default ChoicePicker


