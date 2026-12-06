import styles from './ChatWelcome.module.css'
import LockIcon from '../Icons/LockIcon'

function ChatWelcome({ name }) {
    return (
        <div className={styles.welcome}>
            <div className={styles.hello}>
                <h1 className={styles.headline}>
                    Hi, <span className={styles.name}>{name}</span>
                </h1>
                <p className={styles.hint}>Select a chat to start messaging</p>
            </div>
            <div className={styles.info}>
                <span className={styles.label}>
                    <LockIcon />
                    Message privacy
                </span>
                <div className={styles.facts}>
                    <p>Civenth stores messages on its servers. Chats currently have no end-to-end encryption.</p>
                </div>
            </div>
        </div>
    )
}

export default ChatWelcome
