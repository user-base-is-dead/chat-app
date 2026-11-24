import { useEffect, useState } from 'react'
import styles from './ContactPicker.module.css'
import { addContact, getContacts } from '../api/wallets'
import { shortAddress } from '../crypto/amounts'
import { sameAddress } from '../crypto/others/addressForms'

function ContactPicker({ network, address, memo, onChoose }) {
    const [contacts, setContacts] = useState([])
    const [open, setOpen] = useState(false)
    const [saving, setSaving] = useState(false)
    const [name, setName] = useState('')
    const [error, setError] = useState('')

    useEffect(() => {
        let active = true
        getContacts().then((reply) => active && setContacts(reply.contacts)).catch(() => {})
        return () => {
            active = false
        }
    }, [])

    const usable = contacts.filter((contact) => (network.kind === 'evm' ? contact.kind === 'evm' : contact.chainId === network.chainId))
    const saved = usable.find((contact) => sameAddress(contact.address, address, network))

    const save = async () => {
        setError('')
        try {
            const reply = await addContact({ name: name.trim(), chainId: network.chainId, address, memo })
            setContacts(reply.contacts)
            setSaving(false)
            setName('')
        } catch (err) {
            setError(err.message)
        }
    }

    return (
        <div className={styles.box}>
            {saved && <span className={styles.hint}>Saved as {saved.name}</span>}
            <div className={styles.buttons}>
                {usable.length > 0 && <button type="button" className={styles.link} onClick={() => setOpen(!open)}>{open ? 'Hide address book' : 'Address book'}</button>}
                {address && !saved && !saving && <button type="button" className={styles.link} onClick={() => setSaving(true)}>Save this address</button>}
            </div>
            {open && usable.map((contact) => (
                <button key={contact.id} type="button" className={styles.contact} onClick={() => { onChoose(contact); setOpen(false) }}>
                    <span>{contact.name}</span>
                    <small>{shortAddress(contact.address)}</small>
                </button>
            ))}
            {saving && (
                <div className={styles.save}>
                    <input className={styles.input} type="text" value={name} maxLength={40} placeholder="Name for this address" aria-label="Name for this address" onChange={(e) => setName(e.target.value)} />
                    <button type="button" className={styles.link} disabled={!name.trim()} onClick={save}>Save</button>
                </div>
            )}
            {error && <span className={styles.error}>{error}</span>}
        </div>
    )
}

export default ContactPicker
