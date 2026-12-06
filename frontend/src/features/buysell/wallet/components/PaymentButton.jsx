import Spinner from '../../../../components/Spinner/Spinner'
import styles from '../pages/WalletForm.module.css'

export default function PaymentButton({ busy, children, disabled, type = 'submit', onClick }) {
    return (
        <button className={styles.primary} type={type} disabled={disabled || Boolean(busy)} onClick={onClick} aria-label={busy || undefined} aria-busy={Boolean(busy)}>
            {busy && <span aria-hidden="true"><Spinner size={17} /></span>}
            <span role={busy ? 'status' : undefined}>{busy || children}</span>
        </button>
    )
}
