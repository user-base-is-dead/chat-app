import styles from '../pages/SwapPage.module.css'

const tabs = [['same', 'Same network'], ['between', 'Between networks']]

function SwapTabs({ tab, onChoose }) {
    return (
        <div className={styles.slippages} role="tablist" aria-label="Swap type">
            {tabs.map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? `${styles.slip} ${styles.slipActive}` : styles.slip} onClick={() => onChoose(value)}>{label}</button>)}
        </div>
    )
}

export default SwapTabs
