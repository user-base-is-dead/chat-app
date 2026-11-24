import { useState } from 'react'
import styles from './WalletForm.module.css'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import PasswordRules from '../components/PasswordRules'
import PhraseView from '../components/PhraseView'
import ScreenHeader from '../components/ScreenHeader'
import { saveAddresses, saveKeyring, saveWallet } from '../api/wallets'
import { createKeyring, lockPhrase, unlockMasterKey } from '../crypto/lock'
import { newPhrase, phraseAddress, readPhrase } from '../crypto/keys'
import { deriveAddresses } from '../crypto/others/signer'
import { passwordRules } from '../crypto/passwordRules'

function CreateWalletPage({ existing, networks, keyring, onKeyring, onStale, onCreated, onDone, onBack }) {
    const [words, setWords] = useState('')
    const [name, setName] = useState('')
    const [note, setNote] = useState('')
    const [password, setPassword] = useState('')
    const [repeat, setRepeat] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [created, setCreated] = useState(null)
    const rules = passwordRules(password, repeat)

    const edit = (setter) => (e) => {
        setter(e.target.value)
        setError('')
    }

    const problem = () => {
        if (existing && !readPhrase(words)) return 'Enter the 12 words correctly, in order, with spaces'
        if (!name.trim()) return 'Wallet name is required'
        if (keyring) return password ? '' : 'Enter your wallet password'
        const missing = rules.find((rule) => !rule.met)
        return missing ? `Wallet password needs: ${missing.label}` : ''
    }

    const submit = async (e) => {
        e.preventDefault()
        if (busy) return
        const found = problem()
        setError(found)
        if (found) return
        setBusy(true)
        let masterKey = null
        try {
            if (keyring) {
                masterKey = await unlockMasterKey(keyring, password)
            } else {
                const fresh = await createKeyring(password)
                masterKey = fresh.masterKey
                await saveKeyring(fresh.keyring)
                onKeyring(fresh.keyring)
            }
            const phrase = existing ? readPhrase(words) : newPhrase()
            const address = phraseAddress(phrase)
            const saved = await saveWallet({
                name: name.trim(),
                note: note.trim(),
                address,
                lockedPhrase: lockPhrase(masterKey, phrase, address),
            })
            const wallet = await deriveAddresses(phrase, networks).then((addresses) => saveAddresses(saved.id, addresses)).catch(() => saved)
            setPassword('')
            setRepeat('')
            setWords('')
            onCreated(wallet)
            if (existing) onDone(wallet.id)
            else setCreated({ wallet, phrase })
        } catch (err) {
            if (err.code === 'keyring_exists') onStale()
            setError(err.code === 'keyring_exists' ? 'A wallet password was already set on another device. Enter that password.' : err.message)
        } finally {
            masterKey?.fill(0)
            setBusy(false)
        }
    }

    if (created) {
        return (
            <div className={styles.page}>
                <h2 className={styles.heading}>Keep these 12 words safe</h2>
                <p className={styles.lead}>They are the only way to get this wallet back if you forget your wallet password. They also open this wallet in other wallet apps.</p>
                <PhraseView wallet={created.wallet} networks={networks} phrase={created.phrase} />
                <button className={styles.primary} type="button" onClick={() => onDone(created.wallet.id)}>I have saved them</button>
            </div>
        )
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title={existing ? 'Add existing wallet' : 'New wallet'} onBack={onBack} />
            <form className={styles.form} onSubmit={submit}>
                {existing && (
                    <label className={styles.wordsField}>
                        <span>The 12 words of your wallet</span>
                        <textarea
                            rows={3}
                            value={words}
                            maxLength={600}
                            autoCapitalize="none"
                            autoComplete="off"
                            autoCorrect="off"
                            spellCheck={false}
                            placeholder="word1 word2 word3 …"
                            onChange={edit(setWords)}
                        />
                    </label>
                )}
                <Input label="Wallet name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
                <Input label="Note: what is this wallet for? (optional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
                <p className={styles.hint}>
                    {keyring
                        ? 'Enter your wallet password. It locks this wallet on your device before it is saved.'
                        : 'Set one wallet password for all your wallets. Make it different from your login password. We never receive it, so we cannot reset it.'}
                </p>
                {!keyring && <PasswordRules rules={rules} started={password !== ''} />}
                <Input type="password" label="Wallet password" value={password} maxLength={128} onChange={edit(setPassword)} />
                {!keyring && <Input type="password" label="Repeat wallet password" value={repeat} maxLength={128} onChange={edit(setRepeat)} />}
                {error && <p className={styles.error}>{error}</p>}
                <button className={styles.primary} type="submit" disabled={busy}>{busy ? <Spinner size={20} /> : existing ? 'Add wallet' : 'Create wallet'}</button>
            </form>
        </div>
    )
}

export default CreateWalletPage
