import { useEffect, useMemo, useRef, useState } from 'react'
import styles from './CoinList.module.css'
import ResendIcon from '../../../../components/Icons/ResendIcon'
import SearchIcon from '../../../../components/Icons/SearchIcon'
import CoinLogo, { NetworkLogo } from './CoinLogo'
import ChoicePicker from './ChoicePicker'
import RollingNumber from '../../../../components/RollingNumber/RollingNumber'
import Spinner from '../../../../components/Spinner/Spinner'
import { balanceDollars, percentText, priceText } from '../crypto/amounts'
import { coinName, labelOf } from '../crypto/coins'
import { exactHoldings, holdingsOf } from '../crypto/holdings'

const FIRST_SHOWN = 8

function CoinRow({ symbol, holdings, balances, price, dayPrice, favourite, onOpen, onRetryNetworks }) {
    const [open, setOpen] = useState(false)
    const [retrying, setRetrying] = useState(false)
    const warning = useRef(null)
    const all = holdings.map((item) => item.network)
    const held = holdings.filter((item) => item.amount > 0n)
    const total = held.reduce((sum, item) => sum + item.number, 0)
    const complete = holdings.length > 0 && holdings.every((item) => item.known && !balances?.[item.network.chainId]?.failed)
    const failed = all.filter(network => balances?.[network.chainId]?.failed)
    const hasBalance = holdings.some(item => item.known)
    const loading = !hasBalance && !failed.length
    const name = coinName(symbol) || labelOf(symbol)

    useEffect(() => {
        if (!open) return
        const dismiss = (event) => {
            if (!warning.current?.contains(event.target)) setOpen(false)
        }
        const escape = (event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            event.stopImmediatePropagation()
            setOpen(false)
        }
        document.addEventListener('pointerdown', dismiss)
        document.addEventListener('keydown', escape, true)
        return () => {
            document.removeEventListener('pointerdown', dismiss)
            document.removeEventListener('keydown', escape, true)
        }
    }, [open])

    const retry = async () => {
        setRetrying(true)
        try {
            await onRetryNetworks(failed.map(network => network.chainId))
        } finally {
            setRetrying(false)
        }
    }
    const shown = (held.length > 0 ? held.map((item) => item.network) : all).slice(0, 5)
    const move = price !== null && dayPrice > 0 ? ((price - dayPrice) / dayPrice) * 100 : null
    const moveText = move === null ? null : `${move >= 0 ? '+' : '−'}${percentText(move)}`

    return (
        <div className={styles.entry}>
        <button className={styles.row} type="button" onClick={() => onOpen(symbol)}>
            <CoinLogo symbol={symbol} network={held.length === 1 ? held[0].network : all.length === 1 ? all[0] : null} />
            <span className={styles.text}>
                <span className={styles.name}>{name}{favourite && <span className={styles.star}>★</span>}</span>
                <span className={styles.hint}>
                    {labelOf(symbol)}<span className={styles.narrow}> · {priceText(price)}{moveText && <span className={move >= 0 ? styles.up : styles.down}>{moveText}</span>}</span>
                    <span className={styles.networks}>{shown.map((network) => <NetworkLogo key={network.chainId} network={network} size={14} />)}</span>
                </span>
            </span>
            <span className={styles.price}>
                {priceText(price)}
                {moveText && <span className={move >= 0 ? styles.up : styles.down}>{moveText}</span>}
            </span>
            <span className={styles.end}>
                <span className={styles.big}>{loading ? <Spinner size={13} /> : complete ? <RollingNumber text={exactHoldings(held)} /> : hasBalance ? `${exactHoldings(held)}+` : '–'} {labelOf(symbol)}</span>
                <span className={styles.hint}>
                    {loading ? <Spinner size={11} /> : hasBalance && price !== null ? <RollingNumber text={balanceDollars(total * price)} /> : '–'}
                </span>
            </span>
        </button>
        {(failed.length > 0 || retrying) && <div className={styles.issue} ref={warning}>
            <button className={styles.fault} type="button" aria-label={`Balance issue for ${name}`}
                aria-expanded={open} onClick={() => setOpen(value => !value)}>!</button>
            {open && <div className={styles.issuePanel}>
                <div>
                    <strong>{retrying ? 'Updating…' : `Could not update ${name}`}</strong>
                    {failed.length > 0 && (failed.length > 1 || failed[0].name !== name) &&
                        <small title={failed.map(network => network.name).join(', ')}>{failed.length === 1 ? failed[0].name : `${failed.length} networks`}</small>}
                </div>
                <button className={styles.issueRetry} type="button" aria-label={`Retry ${name} balance`}
                    disabled={retrying} onClick={retry}>{retrying ? <Spinner size={16} /> : <ResendIcon />}</button>
            </div>}
        </div>}
        </div>
    )
}

const NO_MARKS = {}

function CoinList({ symbols, networks, balances, prices, marks = NO_MARKS, onOpen, onManage, onRetryNetworks }) {
    const [query, setQuery] = useState('')
    const [all, setAll] = useState(false)
    const [chain, setChain] = useState('')
    const selectedNetworks = useMemo(() => chain ? networks.filter((network) => String(network.chainId) === chain) : networks, [networks, chain])
    const needle = query.trim().toLowerCase()
    const ranked = useMemo(() => [...new Set(symbols)]
        .filter((symbol) => marks[symbol] !== 'hidden')
        .map((symbol) => {
            const holdings = holdingsOf(balances, symbol, selectedNetworks)
            return { symbol, holdings, favourite: marks[symbol] === 'favourite', held: holdings.some((item) => item.amount > 0n), value: holdings.reduce((sum, item) => sum + item.number, 0) * (prices[symbol]?.price ?? 0) }
        })
        .filter((item) => item.holdings.length > 0)
        .sort((a, b) => Number(b.favourite) - Number(a.favourite) || Number(b.held) - Number(a.held) || b.value - a.value), [symbols, selectedNetworks, balances, prices, marks])
    const found = ranked.filter(({ symbol }) => !needle || labelOf(symbol).toLowerCase().includes(needle) || coinName(symbol).toLowerCase().includes(needle))
    const heldCount = ranked.filter((item) => item.held || item.favourite).length
    const limit = Math.max(FIRST_SHOWN, heldCount)
    const shown = all || needle ? found : found.slice(0, limit)

    return (
        <section className={styles.list}>
            <div className={styles.tools}>
                <label className={styles.search}>
                    <SearchIcon />
                    <input type="text" value={query} placeholder="Search tokens" onChange={(e) => setQuery(e.target.value)} />
                </label>
                <ChoicePicker label="Filter tokens by network" className={styles.networkFilter} chosen={chain} onChoose={(value) => { setChain(value); setAll(false) }} options={[
                    { value: '', label: 'All networks' },
                    ...networks.map((network) => ({ value: String(network.chainId), label: network.name, search: network.native, icon: <NetworkLogo network={network} size={20} /> })),
                ]} />
                {onManage && <button className={styles.manage} type="button" onClick={onManage}>Manage tokens</button>}
            </div>
            <div className={styles.head} aria-hidden="true"><span>Asset</span><span>Price</span><span>Balance</span></div>
            {shown.map(({ symbol, holdings, favourite }) => (
                <CoinRow key={symbol} symbol={symbol} holdings={holdings} balances={balances} price={prices[symbol]?.price ?? null} dayPrice={prices[symbol]?.dayPrice} favourite={favourite} onOpen={onOpen} onRetryNetworks={onRetryNetworks} />
            ))}
            {shown.length === 0 && <p className={styles.empty}>No token found</p>}
            {!needle && found.length > limit && (
                <button className={styles.more} type="button" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${found.length} tokens`}</button>
            )}
        </section>
    )
}

export default CoinList
