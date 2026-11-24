import { useState } from 'react'
import styles from './OtherTokens.module.css'
import { NetworkLogo } from './CoinLogo'
import { shortAddress, shortAmount } from '../crypto/amounts'

function OtherTokens({ networks, balances }) {
    const [open, setOpen] = useState(false)
    const tokens = networks.flatMap((network) => (balances?.[network.chainId]?.tokens ?? []).map((token) => ({ ...token, network })))

    if (tokens.length === 0) return null

    return (
        <section className={styles.list}>
            <button className={styles.head} type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
                Unverified tokens ({tokens.length})
                <span>{open ? 'Hide' : 'Show'}</span>
            </button>
            {open && (
                <>
                    <p className={styles.warning}>Anyone can send a token here without asking you. Never open a link from a token name or send coins because of one. These tokens are not counted in your balance.</p>
                    {tokens.map(({ network, contract, symbol, decimals, amount }) => (
                        <div key={`${network.chainId} ${contract}`} className={styles.row}>
                            <NetworkLogo network={network} size={32} />
                            <span className={styles.text}>
                                <span className={styles.name}>{symbol || shortAddress(contract)}</span>
                                <span className={styles.hint}>{symbol ? `${shortAddress(contract)} · ` : ''}{network.name}</span>
                            </span>
                            <span className={styles.end}>
                                {decimals !== undefined && <span>{shortAmount(amount, decimals)}</span>}
                                <span className={styles.unverified}>Unverified</span>
                            </span>
                        </div>
                    ))}
                </>
            )}
        </section>
    )
}

export default OtherTokens
