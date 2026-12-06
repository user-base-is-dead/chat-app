import styles from './NetworkFilter.module.css'
import { NetworkLogo } from './CoinLogo'
import { AllNetworksIcon, MoreNetworksIcon } from './WalletIcons'

const QUICK = 4

function Tile({ label, name, active, onClick, children }) {
    return (
        <button type="button" className={active ? `${styles.tile} ${styles.active}` : styles.tile} aria-pressed={active} aria-label={name} title={name} onClick={onClick}>
            <span className={styles.circle}>{children}</span>
            <span className={styles.label}>{label}</span>
        </button>
    )
}

function NetworkFilter({ networks, chosen, onChoose, onMore }) {
    const first = networks.slice(0, QUICK)
    const picked = networks.find((network) => network.chainId === chosen)
    const quick = !picked || first.includes(picked) ? first : [...first.slice(0, QUICK - 1), picked]
    const rest = networks.length - quick.length

    return (
        <div className={styles.row} role="group" aria-label="Network">
            <Tile label="All" name="All networks" active={!chosen} onClick={() => onChoose(null)}><AllNetworksIcon /></Tile>
            {quick.map((network) => (
                <Tile key={network.chainId} label={network.name.split(' ')[0]} name={network.name} active={network.chainId === chosen} onClick={() => onChoose(network.chainId)}>
                    <NetworkLogo network={network} size={28} />
                </Tile>
            ))}
            {rest > 0 && <Tile label={`${rest} more`} name={`${rest} more networks`} active={false} onClick={onMore}><MoreNetworksIcon /></Tile>}
        </div>
    )
}

export default NetworkFilter
