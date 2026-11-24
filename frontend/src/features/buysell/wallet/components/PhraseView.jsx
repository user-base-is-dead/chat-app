import { useState } from 'react'
import styles from './PhraseView.module.css'
import CopyIcon from '../../../../components/Icons/CopyIcon'
import { copyText } from '../copyText'

function PhraseView({ wallet, networks, phrase }) {
    const [copied, setCopied] = useState('')

    const copy = async () => {
        const text = [
            `Wallet Name: ${wallet.name}`,
            wallet.note && `Note: ${wallet.note}`,
            `Networks: ${networks.map((network) => network.name).join(', ')}`,
            `Address: ${wallet.address}`,
            `12 words: ${phrase}`,
        ].filter(Boolean).join('\n')
        setCopied(await copyText(text) ? 'Copied' : 'Could not copy')
        setTimeout(() => setCopied(''), 2000)
    }

    return (
        <div className={styles.view}>
            <div className={styles.about}>
                <span className={styles.name}>{wallet.name}</span>
                {wallet.note && <span className={styles.note}>{wallet.note}</span>}
                <span className={styles.address}>{wallet.address}</span>
            </div>
            <ol className={styles.words}>
                {phrase.split(' ').map((word, index) => (
                    <li key={index}><span>{index + 1}</span>{word}</li>
                ))}
            </ol>
            <p className={styles.warning}>Anyone with these words can take all the coins in this wallet. Other apps on this device may be able to read what you copy.</p>
            <button className={styles.copy} type="button" onClick={copy}><CopyIcon />{copied || 'Copy name, note and 12 words'}</button>
        </div>
    )
}

export default PhraseView
