import { useEffect, useRef, useState } from 'react'
import styles from './WalletListPage.module.css'
import { MoreMenu } from '../../../../components/BottomTabs/BottomTabs'
import SettingsIcon from '../../../../components/Icons/SettingsIcon'
import PlusIcon from '../../../../components/Icons/PlusIcon'
import AddOptions from '../components/AddOptions'
import WalletRow from '../components/WalletRow'

function WalletListPage({ wallets, testnet, totalOf, list, activeId, onSettings, onList, onOpenWallet, onAdd }) {
    const [adding, setAdding] = useState(false)
    const trigger = useRef(null)
    const picker = useRef(null)

    useEffect(() => {
        if (!adding) return
        const outside = (event) => {
            if (!picker.current?.contains(event.target)) setAdding(false)
        }
        const escape = (event) => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            setAdding(false)
            trigger.current?.focus()
        }
        document.addEventListener('pointerdown', outside)
        document.addEventListener('focusin', outside)
        document.addEventListener('keydown', escape, true)
        return () => {
            document.removeEventListener('pointerdown', outside)
            document.removeEventListener('focusin', outside)
            document.removeEventListener('keydown', escape, true)
        }
    }, [adding])

    const deleted = wallets.filter((wallet) => wallet.deletedAt)
    const showDeleted = list === 'deleted'
    const shown = showDeleted ? deleted : wallets.filter((wallet) => !wallet.deletedAt)

    return (
        <div className={styles.list}>
            <div className={styles.header}>
                <MoreMenu className={styles.round} />
                <h1 className={styles.title}>Crypto Wallet</h1>
                {!showDeleted && (
                    <div ref={picker} className={styles.picker}>
                        <button ref={trigger} className={styles.round} type="button" aria-label="Add wallet" aria-expanded={adding} onClick={() => setAdding(!adding)}>
                            <PlusIcon />
                        </button>
                        {adding && (
                            <div className={styles.popover}>
                                <AddOptions onChoose={(screen) => { setAdding(false); onAdd(screen) }} />
                            </div>
                        )}
                    </div>
                )}
            </div>
            <div className={styles.listTools}>
            <div className={styles.tabs} role="group" aria-label="Wallet lists">
                {[['active', 'Wallets'], ['deleted', 'Deleted Wallets']].map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={list === id} onClick={() => { if (list !== id) onList(id) }}>
                        {label}
                    </button>
                ))}
            </div>
                <button className={styles.round} type="button" aria-label="Wallet settings" title="Wallet settings" onClick={onSettings}><SettingsIcon /></button>
            </div>
            {testnet && <p className={styles.notice}>Testnet. These coins are for testing and have no real value. Do not send real coins here.</p>}
            <div className={styles.rows}>
                {shown.map((wallet) => (
                    <WalletRow
                        key={wallet.id}
                        wallet={wallet}
                        total={totalOf(wallet.id)}
                        active={wallet.id === activeId}
                        onOpen={() => onOpenWallet(wallet.id)}
                    />
                ))}
                {shown.length === 0 && <p className={styles.empty}>{showDeleted ? 'No deleted wallets' : 'No wallets yet'}</p>}
            </div>

        </div>
    )
}

export default WalletListPage
