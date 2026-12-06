import styles from './BalanceCard.module.css'
import SettingsIcon from '../../../../components/Icons/SettingsIcon'
import RefreshButton from './RefreshButton'
import RollingNumber from '../../../../components/RollingNumber/RollingNumber'
import Spinner from '../../../../components/Spinner/Spinner'
import { balanceDollars, dollars, percentText } from '../crypto/amounts'

function BalanceCard({ wallet, testnet, total, partial, change, refreshing, onRefresh, onSettings, children }) {
    const shown = change && total > 0
    const rising = !change || change.amount >= 0

    return (
        <section className={styles.card} aria-label="Wallet balance and actions">
            <div className={styles.top}>
                <span className={styles.name}>{wallet.name}</span>
                {(wallet.deletedAt || testnet) && <span className={styles.badge}>{wallet.deletedAt ? 'Deleted' : 'Testnet'}</span>}
                <span className={styles.space} />
                <RefreshButton running={refreshing} onRefresh={onRefresh} />
                <button type="button" className={styles.settings} aria-label="Wallet settings" title="Wallet settings" onClick={onSettings}><SettingsIcon /></button>
            </div>
            {wallet.note && <p className={styles.note}>{wallet.note}</p>}
            <div className={styles.main}>
                <div className={styles.amounts}>
                    <span className={styles.caption}>{partial && total !== null ? 'Balance loaded so far' : 'Total balance'}</span>
                    <span className={styles.total}>
                        {total === null ? <span className={styles.loading} aria-label="Loading balance"><Spinner size={24} /></span> : <RollingNumber text={balanceDollars(total)} />}
                    </span>
                    <span className={`${styles.change} ${shown ? (rising ? styles.up : styles.down) : ''}`} aria-hidden={!shown}>
                        {shown && (
                            <>
                                <span className={rising ? styles.arrow : `${styles.arrow} ${styles.arrowDown}`} />
                                {dollars(Math.abs(change.amount))} ({percentText(change.percent)})
                            </>
                        )}
                    </span>
                </div>
                {children}
            </div>
        </section>
    )
}

export default BalanceCard
