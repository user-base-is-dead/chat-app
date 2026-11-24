import styles from './ScreenHeader.module.css'
import BackIcon from '../../../../components/Icons/BackIcon'

function ScreenHeader({ title, onBack, phoneOnly, children }) {
    return (
        <div className={phoneOnly ? `${styles.header} ${styles.phoneOnly}` : styles.header}>
            <button className={styles.back} type="button" aria-label="Back" onClick={onBack}><BackIcon /></button>
            <h2 className={styles.title}>{title}</h2>
            {children}
        </div>
    )
}

export default ScreenHeader
