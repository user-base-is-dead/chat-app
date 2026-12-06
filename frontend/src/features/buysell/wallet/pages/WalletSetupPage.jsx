import { useEffect, useRef, useState } from 'react'
import styles from './WalletForm.module.css'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import ScreenHeader from '../components/ScreenHeader'
import { saveAddresses } from '../api/wallets'
import { unlockPhrase } from '../crypto/keys'
import { deriveAddresses } from '../crypto/others/signer'

function WalletSetupPage({ wallet, networks, allNetworks, keyring, onSaved, onBack }) {
    const [password, setPassword] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const mounted = useRef(true)
    const missing = allNetworks.filter(network => !networks.includes(network))

    useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
    }, [])

    const submit = async (e) => {
        e.preventDefault()
        if (busy || !password || !missing.length) return
        setBusy(true)
        setError('')
        try {
            const phrase = await unlockPhrase(wallet, keyring, password)
            const addresses = await deriveAddresses(phrase, missing)
            const updated = await saveAddresses(wallet.id, addresses)
            onSaved(updated, mounted.current)
        } catch (err) {
            setPassword('')
            setError(err.message)
            setBusy(false)
        }
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title="Complete wallet setup" onBack={onBack} />
            <form className={styles.form} onSubmit={submit}>
                <p className={styles.hint}>Enter your wallet password once to generate the addresses missing from this wallet.</p>
                <Input type="password" label="Wallet password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} />
                {error && <p className={styles.error}>{error}</p>}
                <button className={styles.primary} type="submit" disabled={busy || !password}>{busy ? <Spinner size={20} /> : 'Complete setup'}</button>
            </form>
        </div>
    )
}

export default WalletSetupPage
