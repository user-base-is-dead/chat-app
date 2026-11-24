import { useState } from 'react'
import styles from './RefreshButton.module.css'
import ResendIcon from '../../../../components/Icons/ResendIcon'

const TURN = 700

function RefreshButton({ running, onRefresh }) {
    const [clicked, setClicked] = useState(0)

    const refresh = () => {
        const started = Date.now()
        setClicked(started)
        setTimeout(() => setClicked((current) => (current === started ? 0 : current)), TURN)
        onRefresh()
    }

    const spin = clicked ? styles.fast : running ? styles.slow : ''

    return (
        <button className={styles.button} type="button" aria-label="Refresh" onClick={refresh}>
            <span key={clicked} className={`${styles.icon} ${spin}`}><ResendIcon /></span>
        </button>
    )
}

export default RefreshButton
