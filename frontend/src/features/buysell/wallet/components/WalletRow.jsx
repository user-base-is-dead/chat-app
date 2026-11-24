import styles from './WalletRow.module.css'
import { WalletIcon } from './WalletIcons'
import { shortAddress } from '../crypto/amounts'

function WalletRow({ wallet, total, active, onOpen }) {
    return (
        <button className={active ? `${styles.row} ${styles.active}` : styles.row} type="button" aria-current={active ? 'true' : undefined} onClick={onOpen}>
            <span className={styles.icon}><WalletIcon /></span>
            <span className={styles.text}>
                <span className={styles.name}>{wallet.name}</span>
                <span className={styles.hint}>{wallet.note || shortAddress(wallet.address)}</span>
            </span>
            <span className={styles.amounts}>{total}</span>
        </button>
    )
}

export default WalletRow
