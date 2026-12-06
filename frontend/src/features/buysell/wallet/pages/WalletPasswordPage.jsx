import { useState } from 'react'
import styles from './WalletForm.module.css'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import ScreenHeader from '../components/ScreenHeader'
import PasswordRules from '../components/PasswordRules'
import { changeWalletPassword } from '../crypto/keys'
import { passwordRules } from '../crypto/passwordRules'

export default function WalletPasswordPage({ wallet, onBack }) {
    const [password, setPassword] = useState('')
    const [next, setNext] = useState('')
    const [repeat, setRepeat] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [done, setDone] = useState(false)
    const rules = passwordRules(next, repeat)
    const save = async (event) => {
        event.preventDefault()
        if (busy) return
        const missing = rules.find((rule) => !rule.met)
        if (!password || missing) { setError(!password ? 'Enter the current password for this wallet' : `Wallet password needs: ${missing.label}`); return }
        setBusy(true)
        setError('')
        try {
            await changeWalletPassword(wallet, password, next)
            setPassword('')
            setNext('')
            setRepeat('')
            setDone(true)
        } catch (err) {
            setError(err.message)
        } finally {
            setBusy(false)
        }
    }
    return <div className={styles.page}>
        <ScreenHeader title="Wallet password" onBack={onBack} />
        <p className={styles.lead}>Set a password just for {wallet.name}. Its address and recovery words stay the same.</p>
        {done ? <><p role="status">Password saved for this wallet.</p><button className={styles.primary} type="button" onClick={onBack}>Done</button></> : <form className={styles.form} onSubmit={save}>
            <Input type="password" label="Current wallet password" value={password} maxLength={128} onChange={(event) => setPassword(event.target.value)} />
            <PasswordRules rules={rules} started={next !== ''} />
            <Input type="password" label="New password for this wallet" value={next} maxLength={128} onChange={(event) => setNext(event.target.value)} />
            <Input type="password" label="Repeat new password" value={repeat} maxLength={128} onChange={(event) => setRepeat(event.target.value)} />
            {error && <p className={styles.error} role="alert">{error}</p>}
            <button className={styles.primary} type="submit" disabled={busy}>{busy ? <Spinner size={20} /> : 'Save wallet password'}</button>
        </form>}
    </div>
}
