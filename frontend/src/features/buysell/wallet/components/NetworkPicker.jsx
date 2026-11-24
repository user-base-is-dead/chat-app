import { useState } from 'react'
import styles from './NetworkPicker.module.css'
import { NetworkLogo } from './CoinLogo'

const FEW = 8

function NetworkPicker({ networks, chosen, onChoose, hintOf }) {
    const [query, setQuery] = useState('')
    const [all, setAll] = useState(false)
    const needle = query.trim().toLowerCase()
    const found = networks.filter((network) => !needle || network.name.toLowerCase().includes(needle) || network.native.toLowerCase().includes(needle))
    const current = networks.find((network) => network.chainId === chosen)
    const short = found.slice(0, FEW)
    const shown = all || needle ? found : current && !short.includes(current) ? [current, ...short] : short

    return (
        <div className={styles.list}>
            {networks.length > FEW && <input className={styles.search} type="text" value={query} placeholder="Search networks" aria-label="Search networks" onChange={(e) => setQuery(e.target.value)} />}
            <div className={styles.list} role="radiogroup" aria-label="Network">
                {shown.map((network) => {
                    const active = network.chainId === chosen
                    return (
                        <button key={network.chainId} type="button" role="radio" aria-checked={active} className={active ? `${styles.option} ${styles.active}` : styles.option} onClick={() => onChoose(network.chainId)}>
                            <NetworkLogo network={network} size={26} />
                            <span className={styles.name}>{network.name}</span>
                            {hintOf && <span className={styles.hint}>{hintOf(network)}</span>}
                        </button>
                    )
                })}
            </div>
            {shown.length === 0 && <p className={styles.hint}>No network found</p>}
            {!needle && found.length > FEW && <button type="button" className={styles.more} onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${found.length} networks`}</button>}
        </div>
    )
}

export default NetworkPicker
