import { useState } from 'react'
import styles from './WalletDetailPage.module.css'
import ConfirmDialog from '../../../../components/ConfirmDialog/ConfirmDialog'
import DeleteIcon from '../../../../components/Icons/DeleteIcon'
import EditIcon from '../../../../components/Icons/EditIcon'
import PlusIcon from '../../../../components/Icons/PlusIcon'
import ScreenHeader from '../components/ScreenHeader'
import { KeyIcon, RestoreIcon, SendOutIcon } from '../components/WalletIcons'
import { heldSymbols } from '../crypto/holdings'

export default function WalletSettingsPage({ wallet, balances, networks, symbols, needsSetup, onSetup, onOpen, onDelete, onRestore, onBack }) {
    const held = heldSymbols(balances, symbols, networks)
    const [moveFirst, setMoveFirst] = useState(false)
    const [confirm, setConfirm] = useState(null)
    const [error, setError] = useState('')
    const run = (action) => async () => {
        try {
            await action()
        } catch (err) {
            setError(err.message)
        }
    }

    const askDelete = () => setConfirm({
        title: 'Delete this wallet?',
        text: 'It moves to Deleted. Its coins stay safe and you can still send, receive, copy the 12 words or restore it from there.',
        action: run(onDelete),
    })

    const startDelete = () => {
        if (held.length > 0) setMoveFirst(true)
        else askDelete()
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title="Wallet settings" onBack={onBack} />
            <section className={styles.group}>
                {needsSetup && <button className={styles.row} type="button" onClick={onSetup}><KeyIcon />Complete wallet setup</button>}
                <button className={styles.row} type="button" onClick={() => onOpen('password')}><KeyIcon />Wallet password</button>
                <button className={styles.row} type="button" onClick={() => onOpen('phrase')}><KeyIcon />Back up recovery phrase</button>
                <button className={styles.row} type="button" onClick={() => onOpen('transfer')}><SendOutIcon />Transfer between my wallets</button>
                <button className={styles.row} type="button" onClick={() => onOpen('edit')}><EditIcon />Edit name and note</button>
                <button className={styles.row} type="button" onClick={() => onOpen('tokens')}><PlusIcon />Manage tokens</button>
                {wallet.deletedAt
                    ? <button className={styles.row} type="button" onClick={run(onRestore)}><RestoreIcon />Restore wallet</button>
                    : <button className={`${styles.row} ${styles.danger}`} type="button" onClick={startDelete}><DeleteIcon />Delete wallet</button>}
            </section>
            {moveFirst && (
                <div className={styles.move}>
                    <p>This wallet still has coins. Move them to another wallet first, or delete it and use the coins later from Deleted.</p>
                    <div className={styles.moveButtons}>
                        <button type="button" className={styles.plain} onClick={() => { setMoveFirst(false); askDelete() }}>Delete anyway</button>
                        <button type="button" className={styles.primary} onClick={() => onOpen('transfer')}>Move coins</button>
                    </div>
                </div>
            )}
            {error && <p className={styles.error}>{error}</p>}

            {confirm && <ConfirmDialog title={confirm.title} text={confirm.text} confirmLabel="Yes" onConfirm={confirm.action} onClose={() => setConfirm(null)} />}
        </div>
    )
}
