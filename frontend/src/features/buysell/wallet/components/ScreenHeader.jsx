import { useEffect } from 'react'
import styles from './ScreenHeader.module.css'
import BackIcon from '../../../../components/Icons/BackIcon'

function ScreenHeader({ title, onBack, phoneOnly, children, busy = false }) {
    useEffect(() => {
        const escape = (event) => {
            if (event.key !== 'Escape' || event.repeat || event.defaultPrevented || document.querySelector('dialog[open], [aria-modal="true"], [role="menu"]')) return
            event.preventDefault()
            event.stopImmediatePropagation()
            if (!busy) onBack?.()
        }
        document.addEventListener('keydown', escape)
        return () => document.removeEventListener('keydown', escape)
    }, [onBack, busy])
    return (
        <div className={phoneOnly ? `${styles.header} ${styles.phoneOnly}` : styles.header}>
            <button className={styles.back} type="button" aria-label="Back" onClick={onBack} disabled={busy}><BackIcon /></button>
            <h2 className={styles.title}>{title}</h2>
            {children}
        </div>
    )
}

export default ScreenHeader
