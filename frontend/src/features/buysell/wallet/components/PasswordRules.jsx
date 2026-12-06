import styles from './PasswordRules.module.css'
import CloseIcon from '../../../../components/Icons/CloseIcon'
import TickIcon from '../../../../components/Icons/TickIcon'

function PasswordRules({ rules, started, title = 'Your wallet password needs' }) {
    return (
        <div className={styles.box}>
            <span className={styles.title}>{title}</span>
            <ul className={styles.list}>
                {rules.map((rule) => (
                    <li key={rule.id} className={rule.met ? styles.met : started ? styles.missing : styles.rule}>
                        <span className={styles.mark}>{rule.met ? <TickIcon /> : started ? <CloseIcon /> : <span className={styles.dot} />}</span>
                        <span className={styles.label}>{rule.label}</span>
                        {started && !rule.met && rule.count && <span className={styles.count}>{rule.count}</span>}
                    </li>
                ))}
            </ul>
        </div>
    )
}

export default PasswordRules
