import { useState } from 'react'
import styles from './WalletForm.module.css'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import PhraseView from '../components/PhraseView'
import ScreenHeader from '../components/ScreenHeader'
import { unlockPhrase } from '../crypto/keys'

function PhrasePage({ wallet, networks, keyring, onBack }) {
    const [password, setPassword] = useState('')
    const [phrase, setPhrase] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')

    const submit = async (e) => {
        e.preventDefault()
        if (busy || !password) return
        setBusy(true)
        setError('')
        try {
            setPhrase(await unlockPhrase(wallet, keyring, password))
        } catch (err) {
            setError(err.message)
        } finally {
            setPassword('')
            setBusy(false)
        }
    }

    return (
        <div className={`${styles.page} ${styles.phrasePage}`}>
            <ScreenHeader title="12 words" onBack={onBack} />
            {phrase ? <PhraseView wallet={wallet} networks={networks} phrase={phrase} /> : (
                <form className={styles.form} onSubmit={submit}>
                    <p className={styles.hint}>Enter your wallet password to see the 12 words of {wallet.name}. Make sure nobody is looking at your screen.</p>
                    <Input type="password" label="Wallet password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} />
                    {error && <p className={styles.error}>{error}</p>}
                    <button className={styles.primary} type="submit" disabled={busy || !password}>{busy ? <Spinner size={20} /> : 'Show 12 words'}</button>
                </form>
            )}
        </div>
    )
}

export default PhrasePage
