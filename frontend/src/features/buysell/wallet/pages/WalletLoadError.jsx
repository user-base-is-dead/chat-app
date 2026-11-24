import styles from './WalletPage.module.css'

function WalletLoadError() {
    return (
        <div className={styles.center}>
            <p>The wallet could not be loaded. Check your connection.</p>
            <button className={styles.retry} type="button" onClick={() => window.location.reload()}>Try again</button>
        </div>
    )
}

export default WalletLoadError
