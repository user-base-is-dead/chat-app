import { useState } from 'react'
import styles from './TokenPicker.module.css'
import SearchIcon from '../../../../components/Icons/SearchIcon'
import TickIcon from '../../../../components/Icons/TickIcon'
import { NetworkLogo } from './CoinLogo'
import ScreenHeader from './ScreenHeader'
import { AllNetworksIcon } from './WalletIcons'
import { dollars } from '../crypto/amounts'
import { groupNetworks } from '../networkUse'

const MOST = 4

function Row({ logo, name, hint, end, active, onClick }) {
    return (
        <button type="button" className={active ? `${styles.row} ${styles.current}` : styles.row} aria-pressed={active} onClick={onClick}>
            {logo}
            <span className={styles.text}>
                <span className={styles.symbol}>{name}</span>
                <span className={styles.hint}>{hint}</span>
            </span>
            <span className={styles.side}>{end}{active && <span className={styles.tick}><TickIcon /></span>}</span>
        </button>
    )
}

function NetworkChooser({ networks, uses, counts, values, chosen, onChoose, onBack }) {
    const [query, setQuery] = useState('')
    const needle = query.trim().toLowerCase()
    const found = networks.filter((network) => !needle || `${network.name} ${network.native}`.toLowerCase().includes(needle))
    const groups = needle ? [['Results', found]].filter(() => found.length) : groupNetworks(networks, uses, values, MOST)

    return (
        <div className={styles.page}>
            <ScreenHeader title="Choose network" onBack={onBack} />
            <label className={styles.search}>
                <SearchIcon />
                <input type="text" value={query} placeholder="Search networks" aria-label="Search networks" onChange={(e) => setQuery(e.target.value)} />
            </label>
            {!needle && (
                <div className={styles.list}>
                    <Row logo={<span className={styles.all}><AllNetworksIcon /></span>} name="All networks" hint={`${networks.length} networks`} active={!chosen} onClick={() => onChoose(null)} />
                </div>
            )}
            {groups.map(([title, list]) => (
                <section key={title} className={styles.group}>
                    <h3 className={styles.heading}>{title}</h3>
                    <div className={styles.list}>
                        {list.map((network) => (
                            <Row
                                key={network.chainId}
                                logo={<span className={styles.logo}><NetworkLogo network={network} size={34} /></span>}
                                name={network.name}
                                hint={`${counts[network.chainId]} ${counts[network.chainId] === 1 ? 'coin' : 'coins'}`}
                                end={values[network.chainId] > 0 ? dollars(values[network.chainId]) : null}
                                active={network.chainId === chosen}
                                onClick={() => onChoose(network.chainId)}
                            />
                        ))}
                    </div>
                </section>
            ))}
            {found.length === 0 && <p className={styles.empty}>No network found</p>}
        </div>
    )
}

export default NetworkChooser
