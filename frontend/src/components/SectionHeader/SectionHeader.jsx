import { useContext, useEffect, useState } from 'react'
import { SectionContext } from '../../utils/section'
import { AlertButtons, AlertsPage } from '../AppAlerts/AppAlerts'
import ResendIcon from '../Icons/ResendIcon'
import logo from '../../assets/logo.png'
import styles from './SectionHeader.module.css'

const sections = [['chat', 'Chat'], ['wallet', 'Crypto Wallet'], ['market', 'Buy & Sell']]

export default function SectionHeader({ onRefresh, refreshing }) {
    const { section, openSection } = useContext(SectionContext)
    const [alerts, setAlerts] = useState(false)
    useEffect(() => {
        if (!alerts && section !== 'market') return
        const escape = (event) => {
            if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return
            event.preventDefault()
            if (alerts) setAlerts(false)
            else openSection('chat')
        }
        document.addEventListener('keydown', escape)
        return () => document.removeEventListener('keydown', escape)
    }, [alerts, section, openSection])
    return <>
        <header className={styles.header}>
            <a className={styles.brand} href="#" aria-label="Civenth home" onClick={(event) => { event.preventDefault(); openSection('chat') }}><img src={logo} alt="" /><span>Civenth</span></a>
            <nav className={styles.tabs} aria-label="Application sections">
                {sections.map(([id, label]) => <button key={id} type="button" aria-current={section === id ? 'page' : undefined} onClick={() => { setAlerts(false); openSection(id) }}>{label}</button>)}
            </nav>
            <div className={styles.alerts}><button className={styles.reload} type="button" aria-label="Refresh current screen" disabled={refreshing} onClick={onRefresh}><ResendIcon /></button><AlertButtons onOpen={() => setAlerts(true)} /></div>
        </header>
        {alerts && <div className={styles.notifications}><AlertsPage onBack={() => setAlerts(false)} /></div>}
    </>
}
