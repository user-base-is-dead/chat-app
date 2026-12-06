import { useState } from 'react'
import styles from './TokenPicker.module.css'
import SearchIcon from '../../../../components/Icons/SearchIcon'
import CoinLogo from './CoinLogo'
import NetworkChooser from './NetworkChooser'
import NetworkFilter from './NetworkFilter'
import ScreenHeader from './ScreenHeader'
import { dollars, shortAmount } from '../crypto/amounts'
import { coinName, labelOf } from '../crypto/coins'
import { rankNetworks, usesOf } from '../networkUse'

const SHOWN = 60

function TokenPicker({ title, walletId, options, chosen, onChoose, onBack }) {
    const [query, setQuery] = useState('')
    const [chainId, setChainId] = useState(null)
    const [choosing, setChoosing] = useState(false)
    const [uses] = useState(() => usesOf(walletId))
    const counts = {}
    const values = {}
    for (const { network, value } of options) {
        counts[network.chainId] = (counts[network.chainId] ?? 0) + 1
        values[network.chainId] = (values[network.chainId] ?? 0) + (value ?? 0)
    }
    const networks = rankNetworks([...new Map(options.map(({ network }) => [network.chainId, network])).values()], uses, values)
    const needle = query.trim().toLowerCase()
    const found = options.filter(({ network, symbol }) => (!chainId || network.chainId === chainId)
        && (!needle || `${labelOf(symbol)} ${coinName(symbol)} ${network.name}`.toLowerCase().includes(needle)))

    if (choosing) {
        const choose = (next) => {
            setChainId(next)
            setChoosing(false)
        }
        return <NetworkChooser networks={networks} uses={uses} counts={counts} values={values} chosen={chainId} onChoose={choose} onBack={() => setChoosing(false)} />
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title={title} onBack={onBack} />
            <label className={styles.search}>
                <SearchIcon />
                <input type="text" value={query} placeholder="Search" onChange={(e) => setQuery(e.target.value)} />
            </label>
            {networks.length > 1 && <NetworkFilter networks={networks} chosen={chainId} onChoose={setChainId} onMore={() => setChoosing(true)} />}
            <div className={styles.list}>
                {found.slice(0, SHOWN).map(({ network, symbol, amount, decimals, value }) => {
                    const active = chosen && chosen.network.chainId === network.chainId && chosen.symbol === symbol
                    return (
                        <button key={`${network.chainId} ${symbol}`} type="button" className={active ? `${styles.row} ${styles.current}` : styles.row} onClick={() => onChoose({ chainId: network.chainId, symbol })}>
                            <CoinLogo symbol={symbol} network={network} size={38} />
                            <span className={styles.text}>
                                <span className={styles.symbol}>{labelOf(symbol)}<span className={styles.tag}>{network.name}</span></span>
                                <span className={styles.hint}>{coinName(symbol)}</span>
                            </span>
                            <span className={styles.end}>
                                <span>{amount === null ? '–' : shortAmount(amount, decimals)}</span>
                                {amount > 0n && value !== null && <span className={styles.hint}>{dollars(value)}</span>}
                            </span>
                        </button>
                    )
                })}
                {found.length === 0 && <p className={styles.empty}>Nothing found</p>}
                {found.length > SHOWN && <p className={styles.empty}>Search to see {found.length - SHOWN} more</p>}
            </div>
        </div>
    )
}

export default TokenPicker
