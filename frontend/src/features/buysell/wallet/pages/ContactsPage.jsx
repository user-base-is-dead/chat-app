import { useEffect, useState } from 'react'
import form from './WalletForm.module.css'
import styles from './TokensPage.module.css'
import Input from '../../../../components/Input/Input'
import { NetworkLogo } from '../components/CoinLogo'
import NetworkPicker from '../components/NetworkPicker'
import ScreenHeader from '../components/ScreenHeader'
import { addContact, getContacts, removeContact } from '../api/wallets'
import { shortAddress } from '../crypto/amounts'
import { memoLabels } from '../crypto/others/transfer'

function ContactsPage({ allNetworks, onBack }) {
    const [contacts, setContacts] = useState(null)
    const [adding, setAdding] = useState(false)
    const [chainId, setChainId] = useState(allNetworks[0].chainId)
    const [name, setName] = useState('')
    const [address, setAddress] = useState('')
    const [memo, setMemo] = useState('')
    const [error, setError] = useState('')
    const network = allNetworks.find((item) => item.chainId === chainId)
    const memoLabel = memoLabels[network.kind]

    useEffect(() => {
        let active = true
        getContacts().then((reply) => active && setContacts(reply.contacts)).catch((err) => active && setError(err.message))
        return () => {
            active = false
        }
    }, [])

    const run = async (action) => {
        setError('')
        try {
            const reply = await action()
            setContacts(reply.contacts)
            return true
        } catch (err) {
            setError(err.message)
            return false
        }
    }

    const submit = async (e) => {
        e.preventDefault()
        const saved = await run(() => addContact({ name: name.trim(), chainId, address: address.trim(), memo: memoLabel ? memo.trim() : '' }))
        if (!saved) return
        setAdding(false)
        setName('')
        setAddress('')
        setMemo('')
    }

    return (
        <div className={form.page}>
            <ScreenHeader title="Address book" onBack={onBack} />
            {error && <p className={form.error}>{error}</p>}
            {contacts?.length === 0 && !adding && <p className={form.hint}>No saved addresses yet</p>}
            <section className={styles.list}>
                {(contacts ?? []).map((contact) => {
                    const place = allNetworks.find((item) => item.chainId === contact.chainId)
                    return (
                        <div key={contact.id} className={styles.row}>
                            {place && <NetworkLogo network={place} size={34} />}
                            <span className={styles.text}>
                                <span className={styles.name}>{contact.name}</span>
                                <span className={styles.hint}>{contact.kind === 'evm' ? '0x networks' : place?.name ?? 'Other network'} · {shortAddress(contact.address)}</span>
                            </span>
                            <button type="button" className={styles.button} onClick={() => run(() => removeContact(contact.id))}>Remove</button>
                        </div>
                    )
                })}
            </section>
            {adding ? (
                <form className={form.form} onSubmit={submit}>
                    <NetworkPicker networks={allNetworks} chosen={chainId} onChoose={setChainId} />
                    <Input label="Name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
                    <Input label={`Address on ${network.name}`} value={address} maxLength={100} onChange={(e) => setAddress(e.target.value)} />
                    {memoLabel && <Input label={memoLabel} value={memo} maxLength={100} onChange={(e) => setMemo(e.target.value)} />}
                    <button className={form.primary} type="submit" disabled={!name.trim() || !address.trim()}>Save address</button>
                </form>
            ) : <button type="button" className={styles.button} onClick={() => setAdding(true)}>Add an address</button>}
        </div>
    )
}

export default ContactsPage
