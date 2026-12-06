import styles from './SendingPopup.module.css'
import Spinner from '../../../../components/Spinner/Spinner'
import TickIcon from '../../../../components/Icons/TickIcon'

function SendingPopup({ step, done }) {
    return (
        <div className={done ? `${styles.popup} ${styles.done}` : styles.popup} role="status" aria-live="polite">
            <span className={styles.icon}>{done ? <TickIcon /> : <Spinner size={18} />}</span>
            <span>{step}</span>
        </div>
    )
}

export default SendingPopup
