import { useState } from 'react'
import styles from './CoinList.module.css'
import ChevronIcon from '../../../../components/Icons/ChevronIcon'
import SearchIcon from '../../../../components/Icons/SearchIcon'
import CoinLogo, { NetworkLogo } from './CoinLogo'
import { dollarsOrDash, priceText, shortNumber } from '../crypto/amounts'
import { coinName, labelOf, networksOf } from '../crypto/coins'
import { holdingsOf } from '../crypto/holdings'

const FIRST_SHOWN = 8

function CoinRow({ symbol, networks, balances, price, favourite, onOpen }) {
    const all = networksOf(symbol, networks)
    const holdings = holdingsOf(balances, symbol, networks)
    const held = holdings.filter((item) => item.amount > 0n)
    const total = held.reduce((sum, item) => sum + item.number, 0)
    const complete = holdings.length > 0 && holdings.every((item) => item.known && !balances?.[item.network.chainId]?.failed)
    const shown = (held.length > 0 ? held.map((item) => item.network) : all).slice(0, 5)

    return (
        <button className={styles.row} type="button" onClick={() => onOpen(symbol)}>
            <CoinLogo symbol={symbol} network={held.length === 1 ? held[0].network : all.length === 1 ? all[0] : null} />
            <span className={styles.text}>
                <span className={styles.name}>{coinName(symbol) || labelOf(symbol)}{favourite && <span className={styles.star}>★</span>}</span>
                <span className={styles.hint}>{labelOf(symbol)} · {priceText(price)}</span>
                <span className={styles.networks}>{shown.map((network) => <NetworkLogo key={network.chainId} network={network} size={16} />)}</span>
            </span>
            <span className={styles.end}>
                <span className={styles.big}>{complete ? shortNumber(total) : '–'} {labelOf(symbol)}</span>
                <span className={styles.hint}>{complete && price !== null ? dollarsOrDash(total * price) : 'Unavailable'}</span>
            </span>
            <span className={styles.chevron}><ChevronIcon /></span>
        </button>
    )
}

const NO_MARKS = {}

function CoinList({ symbols, networks, balances, prices, marks = NO_MARKS, onOpen, onManage }) {
    const [query, setQuery] = useState('')
    const [all, setAll] = useState(false)
    const [chain, setChain] = useState('')
    const selectedNetworks = chain ? networks.filter((network) => String(network.chainId) === chain) : networks
    const needle = query.trim().toLowerCase()
    const valueOf = (symbol) => holdingsOf(balances, symbol, selectedNetworks).reduce((sum, item) => sum + item.number, 0) * (prices[symbol]?.price ?? 0)
    const hasAny = (symbol) => holdingsOf(balances, symbol, selectedNetworks).some((item) => item.amount > 0n)
    const isFavourite = (symbol) => marks[symbol] === 'favourite'
    const visible = [...new Set(symbols)].filter((symbol) => marks[symbol] !== 'hidden' && networksOf(symbol, selectedNetworks).length > 0)
    const sorted = [...visible].sort((a, b) => Number(isFavourite(b)) - Number(isFavourite(a)) || Number(hasAny(b)) - Number(hasAny(a)) || valueOf(b) - valueOf(a))
    const found = sorted.filter((symbol) => !needle || labelOf(symbol).toLowerCase().includes(needle) || coinName(symbol).toLowerCase().includes(needle))
    const heldCount = sorted.filter((symbol) => hasAny(symbol) || isFavourite(symbol)).length
    const limit = Math.max(FIRST_SHOWN, heldCount)
    const shown = all || needle ? found : found.slice(0, limit)

    return (
        <section className={styles.list}>
            <div className={styles.tools}>
                <select aria-label="Filter tokens by network" className={styles.networkFilter} value={chain} onChange={(event) => { setChain(event.target.value); setAll(false) }}>
                    <option value="">All networks</option>
                    {networks.map((network) => <option key={network.chainId} value={String(network.chainId)}>{network.name}</option>)}
                </select>
                {onManage && <button className={styles.more} type="button" onClick={onManage}>Manage tokens</button>}
            </div>
            <label className={styles.search}>
                <SearchIcon />
                <input type="text" value={query} placeholder="Search tokens" onChange={(e) => setQuery(e.target.value)} />
            </label>
            {shown.map((symbol) => (
                <CoinRow key={symbol} symbol={symbol} networks={selectedNetworks} balances={balances} price={prices[symbol]?.price ?? null} favourite={isFavourite(symbol)} onOpen={onOpen} />
            ))}
            {shown.length === 0 && <p className={styles.empty}>No token found</p>}
            {!needle && found.length > limit && (
                <button className={styles.more} type="button" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${found.length} tokens`}</button>
            )}
        </section>
    )
}

export default CoinList
