import { useState } from 'react'
import styles from './WalletForm.module.css'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import ScreenHeader from '../components/ScreenHeader'
import { updateWallet } from '../api/wallets'

function EditWalletPage({ wallet, onSaved, onBack }) {
    const [name, setName] = useState(wallet.name)
    const [note, setNote] = useState(wallet.note ?? '')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')

    const submit = async (e) => {
        e.preventDefault()
        if (busy) return
        if (!name.trim()) {
            setError('Wallet name is required')
            return
        }
        setBusy(true)
        try {
            onSaved(await updateWallet(wallet.id, { name: name.trim(), note: note.trim() }))
        } catch (err) {
            setError(err.message)
            setBusy(false)
        }
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title="Edit wallet" onBack={onBack} />
            <form className={styles.form} onSubmit={submit}>
                <Input label="Wallet name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
                <Input label="Note (optional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
                {error && <p className={styles.error}>{error}</p>}
                <button className={styles.primary} type="submit" disabled={busy}>{busy ? <Spinner size={20} /> : 'Save changes'}</button>
            </form>
        </div>
    )
}

export default EditWalletPage
