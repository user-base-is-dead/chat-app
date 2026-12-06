import { useEffect, useRef, useState } from 'react'
import styles from './WalletForm.module.css'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import PasswordRules from '../components/PasswordRules'
import PhraseView from '../components/PhraseView'
import ScreenHeader from '../components/ScreenHeader'
import { saveAddresses, saveWallet } from '../api/wallets'
import { createKeyring, lockPhrase } from '../crypto/lock'
import { newPhrase, phraseAddress, readPhrase } from '../crypto/keys'
import { deriveAddresses } from '../crypto/others/signer'
import { passwordRules } from '../crypto/passwordRules'

function CreateWalletPage({ existing, networks, onCreated, onDone, onBack }) {
    const [words, setWords] = useState([])
    const [draftWord, setDraftWord] = useState('')
    const [name, setName] = useState('')
    const [note, setNote] = useState('')
    const [password, setPassword] = useState('')
    const [repeat, setRepeat] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [created, setCreated] = useState(null)
    const [pendingAddresses, setPendingAddresses] = useState(null)
    const active = useRef(true)
    useEffect(() => {
        active.current = true
        return () => { active.current = false }
    }, [])
    const rules = passwordRules(password, repeat)

    const edit = setter => event => {
        setter(event.target.value)
        setError('')
    }

    const phraseText = [...words, draftWord].join(' ')

    const acceptWords = (text) => {
        const parts = text.trim().split(/\s+/).filter(Boolean)
        if (!parts.length) return
        if (words.length + parts.length > 12) {
            setError('Enter exactly 12 recovery words')
            return
        }
        setWords([...words, ...parts])
        setDraftWord('')
        setError('')
    }

    const editWord = (event) => {
        const text = event.target.value
        if (/\s/.test(text)) acceptWords(text)
        else {
            setDraftWord(text)
            setError('')
        }
    }

    const wordKey = (event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            acceptWords(draftWord)
        } else if (event.key === 'Backspace' && !draftWord && words.length) {
            setWords(words.slice(0, -1))
            setError('')
        }
    }

    const pasteWords = (event) => {
        const text = event.clipboardData.getData('text').split(/12 words:/i).at(-1).trim()
        if (!/\s/.test(text)) return
        event.preventDefault()
        acceptWords(text)
    }

    const problem = () => {
        if (existing && !readPhrase(phraseText)) return 'Enter the 12 words correctly, in order, with spaces'
        if (!name.trim()) return 'Wallet name is required'
        const missing = rules.find((rule) => !rule.met)
        return missing ? `Wallet password needs: ${missing.label}` : ''
    }

    const submit = async (e) => {
        e.preventDefault()
        if (busy) return
        const found = pendingAddresses ? '' : problem()
        setError(found)
        if (found) return
        setBusy(true)
        let masterKey = null
        try {
            let pending = pendingAddresses
            if (!pending) {
                const fresh = await createKeyring(password)
                masterKey = fresh.masterKey
                const phrase = existing ? readPhrase(phraseText) : newPhrase()
                const address = phraseAddress(phrase)
                const addresses = await deriveAddresses(phrase, networks)
                const saved = await saveWallet({
                    name: name.trim(),
                    note: note.trim(),
                    address,
                    lockedPhrase: lockPhrase(masterKey, phrase, address),
                    keyring: fresh.keyring,
                })
                pending = { wallet: saved, addresses, phrase: existing ? null : phrase }
                onCreated(saved)
                setPendingAddresses(pending)
                setPassword('')
                setRepeat('')
                setWords([])
                setDraftWord('')
            }
            const wallet = Object.keys(pending.addresses).length
                ? await saveAddresses(pending.wallet.id, pending.addresses) : pending.wallet
            const phrase = pending.phrase
            onCreated(wallet)
            if (!active.current) return
            setPendingAddresses(null)
            if (existing) onDone(wallet.id)
            else setCreated({ wallet, phrase })
        } catch (err) {
            setError(err.message)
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
                {!pendingAddresses && existing && (
                    <div className={styles.wordsField}>
                        <label htmlFor="recovery-word">The 12 words of your wallet</label>
                        <div className={styles.wordInput}>
                            <div className={styles.maskedWords}>{words.map((_, index) =>
                                <span key={index} aria-label={`Word ${index + 1} entered`}>{index + 1} · ••••</span>
                            )}</div>
                            <input
                                id="recovery-word"
                                type="password"
                                value={draftWord}
                                maxLength={600}
                                autoCapitalize="none"
                                autoComplete="off"
                                autoCorrect="off"
                                spellCheck={false}
                                enterKeyHint="next"
                                disabled={busy}
                                placeholder={words.length < 12 ? `Word ${words.length + 1}` : '12 words entered'}
                                onChange={editWord}
                                onKeyDown={wordKey}
                                onPaste={pasteWords}
                                aria-describedby="recovery-word-hint"
                            />
                        </div>
                        {words.length > 0 && <button className={styles.clearWords} type="button" disabled={busy} onClick={() => {
                            setWords([])
                            setDraftWord('')
                            setError('')
                        }}>Clear recovery words</button>}
                        <span id="recovery-word-hint" className={styles.hint}>Press Space or Enter after each word, or paste all 12 words.</span>
                    </div>
                )}
                {pendingAddresses ? <p className={styles.hint}>Wallet saved. Finishing setup for its networks.</p> : <>
                <Input label="Wallet name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
                <Input label="Note: what is this wallet for? (optional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
                <p className={styles.hint}>
                    Set a password for this wallet. You can choose a different password or enter the same one yourself. We never receive it, so we cannot reset it.
                </p>
                <PasswordRules rules={rules} started={password !== ''} />
                <Input type="password" label="Wallet password" value={password} maxLength={128} onChange={edit(setPassword)} />
                <Input type="password" label="Repeat wallet password" value={repeat} maxLength={128} onChange={edit(setRepeat)} />
                </>}
                {error && <p className={styles.error}>{error}</p>}
                <button className={styles.primary} type="submit" disabled={busy}>{busy ? <Spinner size={20} /> : pendingAddresses ? 'Retry network setup' : existing ? 'Add wallet' : 'Create wallet'}</button>
            </form>
        </div>
    )
}

export default CreateWalletPage
