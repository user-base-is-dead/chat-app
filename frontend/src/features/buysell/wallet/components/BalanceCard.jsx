import { useState } from 'react'
import styles from './BalanceCard.module.css'
import SettingsIcon from '../../../../components/Icons/SettingsIcon'
import CopyIcon from '../../../../components/Icons/CopyIcon'
import BalanceGraph from './BalanceGraph'
import RefreshButton from './RefreshButton'
import { copyText } from '../copyText'
import { dollars, dollarsOrDash, percentText, shortAddress } from '../crypto/amounts'

function BalanceCard({ wallet, testnet, total, partial, points, moves, isNew, refreshing, onRefresh, onSettings }) {
    const [copied, setCopied] = useState(false)
    const [point, setPoint] = useState(null)
    const start = points[0]?.value
    const moved = start === undefined || total === null ? null : total - start
    const rising = moved === null || moved >= 0
    const percent = moved !== null && !moves && start > 0 ? (moved / start) * 100 : null
    const shown = total === null ? null : point && points.length > 1 ? point.value : total

    const copyAddress = async () => {
        if (!await copyText(wallet.address)) return
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
    }

    return (
        <section className={styles.card}>
            <div className={styles.top}>
                <span className={styles.name}>{wallet.name}</span>
                {(wallet.deletedAt || testnet) && <span className={styles.badge}>{wallet.deletedAt ? 'Deleted' : 'Testnet'}</span>}
                <span className={styles.space} />
                <button type="button" className={styles.settings} aria-label="Wallet settings" title="Wallet settings" onClick={onSettings}><SettingsIcon /></button>
                <RefreshButton running={refreshing} onRefresh={onRefresh} />
            </div>
            {wallet.note && <p className={styles.note}>{wallet.note}</p>}
            <div className={styles.main}>
                <div className={styles.amounts}>
                    <span className={styles.caption}>{partial && total !== null ? 'Balance loaded so far' : 'Total balance'}</span>
                    <span className={styles.total}>{dollarsOrDash(shown)}</span>
                    {point ? (
                        <span className={styles.change}>{new Date(point.at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                    ) : moved !== null && (
                        <span className={`${styles.change} ${rising ? styles.up : styles.down}`}>
                            <span className={rising ? styles.arrow : `${styles.arrow} ${styles.arrowDown}`} />
                            {dollars(Math.abs(moved))}{percent !== null && ` (${percentText(percent)})`} {isNew ? 'since added' : 'in 24h'}{moves ? ', with transfers' : ''}
                        </span>
                    )}
                </div>
                {points.length > 1 && (
                    <div className={styles.graph}>
                        <BalanceGraph points={points} rising={rising} label={`Your holdings, now ${dollarsOrDash(total)}`} onPoint={setPoint} />
                    </div>
                )}
            </div>
            <button className={styles.address} type="button" onClick={copyAddress}>
                <CopyIcon />{copied ? 'Address copied' : shortAddress(wallet.address)}
            </button>
        </section>
    )
}

export default BalanceCard
