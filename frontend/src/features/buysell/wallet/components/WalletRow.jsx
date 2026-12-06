import styles from './WalletRow.module.css'
import { WalletIcon } from './WalletIcons'
import Spinner from '../../../../components/Spinner/Spinner'

function WalletRow({ wallet, total, active, onOpen }) {
    return (
        <button className={active ? `${styles.row} ${styles.active}` : styles.row} type="button" aria-current={active ? 'true' : undefined} onClick={onOpen}>
            <span className={styles.icon}><WalletIcon /></span>
            <span className={styles.text}>
                <span className={styles.name}>{wallet.name}</span>
                {wallet.note && <span className={styles.hint}>{wallet.note}</span>}
            </span>
            <span className={styles.amounts}>{total ?? <Spinner size={16} />}</span>
        </button>
    )
}

export default WalletRow
