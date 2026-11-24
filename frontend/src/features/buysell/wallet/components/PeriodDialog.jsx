import { useEffect, useRef, useState } from 'react'
import styles from './PeriodDialog.module.css'
import BackIcon from '../../../../components/Icons/BackIcon'
import ChevronIcon from '../../../../components/Icons/ChevronIcon'
import CloseIcon from '../../../../components/Icons/CloseIcon'
import { dayText, isFuture, monthNames, thisMonth } from '../crypto/period'

const tabs = [
    { id: 'month', label: 'Month' },
    { id: 'year', label: 'Year' },
    { id: 'dates', label: 'Dates' },
]

function PeriodDialog({ period, firstAt, onChoose, onClose }) {
    const dialog = useRef(null)
    const now = thisMonth()
    const today = dayText(new Date())
    const firstYear = firstAt ? Math.min(new Date(firstAt).getFullYear(), now.year) : now.year
    const years = Array.from({ length: now.year - firstYear + 1 }, (_, i) => now.year - i)
    const [tab, setTab] = useState(period.kind === 'all' ? 'month' : period.kind)
    const [year, setYear] = useState(period.year ?? now.year)
    const [from, setFrom] = useState(period.from ?? dayText(new Date(now.year, now.month, 1)))
    const [to, setTo] = useState(period.to ?? today)
    const badDates = !from || !to || from > to || to > today

    useEffect(() => {
        dialog.current.showModal()
    }, [])

    const closeOnBackdrop = (e) => {
        if (e.target === dialog.current) onClose()
    }

    return (
        <dialog ref={dialog} className={styles.dialog} aria-label="Choose a period" onClose={onClose} onClick={closeOnBackdrop}>
            <div className={styles.content}>
                <div className={styles.top}>
                    <h2 className={styles.title}>Show transactions</h2>
                    <button className={styles.round} type="button" aria-label="Close" onClick={onClose}><CloseIcon /></button>
                </div>
                <div className={styles.tabs} role="group" aria-label="Period type">
                    {tabs.map(({ id, label }) => (
                        <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? `${styles.tab} ${styles.tabActive}` : styles.tab} onClick={() => setTab(id)}>{label}</button>
                    ))}
                </div>

                {tab === 'month' && (
                    <>
                        <div className={styles.year}>
                            <button className={styles.round} type="button" aria-label="Year before" onClick={() => setYear(year - 1)}><BackIcon /></button>
                            <strong>{year}</strong>
                            <button className={styles.round} type="button" aria-label="Year after" disabled={year >= now.year} onClick={() => setYear(year + 1)}><ChevronIcon /></button>
                        </div>
                        <div className={styles.grid}>
                            {monthNames.map((name, month) => {
                                const option = { kind: 'month', year, month }
                                const active = period.kind === 'month' && period.year === year && period.month === month
                                return (
                                    <button key={name} type="button" aria-pressed={active} disabled={isFuture(option)} className={active ? `${styles.option} ${styles.optionActive}` : styles.option} onClick={() => onChoose(option)}>{name}</button>
                                )
                            })}
                        </div>
                    </>
                )}

                {tab === 'year' && (
                    <div className={styles.grid}>
                        {years.map((item) => {
                            const active = period.kind === 'year' && period.year === item
                            return <button key={item} type="button" aria-pressed={active} className={active ? `${styles.option} ${styles.optionActive}` : styles.option} onClick={() => onChoose({ kind: 'year', year: item })}>{item}</button>
                        })}
                    </div>
                )}

                {tab === 'dates' && (
                    <div className={styles.dates}>
                        <label className={styles.date}><span>From</span><input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} /></label>
                        <label className={styles.date}><span>To</span><input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} /></label>
                        <button className={styles.apply} type="button" disabled={badDates} onClick={() => onChoose({ kind: 'dates', from, to })}>Show</button>
                    </div>
                )}

                <button className={styles.all} type="button" aria-pressed={period.kind === 'all'} onClick={() => onChoose({ kind: 'all' })}>All time</button>
            </div>
        </dialog>
    )
}

export default PeriodDialog
