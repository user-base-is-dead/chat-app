import { useState } from 'react'
import styles from './WalletForm.module.css'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import { NetworkLogo } from '../components/CoinLogo'
import ScreenHeader from '../components/ScreenHeader'
import { saveAddresses } from '../api/wallets'
import { unlockPhrase } from '../crypto/keys'
import { deriveAddresses } from '../crypto/others/signer'

function NetworksPage({ wallet, networks, allNetworks, keyring, onSaved, onBack }) {
    const [password, setPassword] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const off = allNetworks.filter((network) => !networks.includes(network))

    const submit = async (e) => {
        e.preventDefault()
        if (busy || !password) return
        setBusy(true)
        setError('')
        try {
            const phrase = await unlockPhrase(wallet, keyring, password)
            onSaved(await saveAddresses(wallet.id, await deriveAddresses(phrase, off)))
        } catch (err) {
            setPassword('')
            setError(err.message)
            setBusy(false)
        }
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title="More networks" onBack={onBack} />
            <form className={styles.form} onSubmit={submit}>
                <div className={styles.networkGrid}>
                    {off.map((network) => <span key={network.chainId}><NetworkLogo network={network} size={26} />{network.name}</span>)}
                </div>
                <p className={styles.hint}>The same 12 words open a separate address on each of these networks. Enter your wallet password once so this device can make the addresses. Only the addresses are saved, never the words.</p>
                <Input type="password" label="Wallet password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} />
                {error && <p className={styles.error}>{error}</p>}
                <button className={styles.primary} type="submit" disabled={busy || !password}>{busy ? <Spinner size={20} /> : 'Turn on'}</button>
            </form>
        </div>
    )
}

export default NetworksPage
