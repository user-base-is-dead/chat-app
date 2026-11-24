import { useState } from 'react'
import styles from './HistoryPage.module.css'
import CoinLogo from '../components/CoinLogo'
import ScreenHeader from '../components/ScreenHeader'
import { fullAmount, shortAddress } from '../crypto/amounts'
import { coinOf, labelOf } from '../crypto/coins'
import { addressOn, transferLink } from '../crypto/networks'
import { useHistory } from '../useHistory'

const dateLabel = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

function units(item, raw, asset = item.asset, chainId = item.chainId) {
    const coin = coinOf(chainId, asset)
    return raw != null && coin ? fullAmount(BigInt(raw), coin.decimals) + ' ' + labelOf(asset) : 'Unavailable'
}

const statusNames = { pending: 'Pending', done: 'Completed', failed: 'Failed' }

function titleOf(item) {
    if (item.type === 'swap') return 'Swap'
    if (item.type === 'bridge') return 'Swap'
    if (item.type === 'approve') return 'Permission'
    return item.direction === 'in' ? 'Receive' : 'Send'
}

const arrivals = { pending: 'On the way', done: 'Arrived', returning: 'Could not be delivered. It is being returned.', returned: 'Returned to your wallet' }

function isSwap(item) {
    return item.type === 'swap' || item.type === 'bridge'
}

function arrivalOf(item) {
    if (item.status === 'failed') return 'Failed'
    return item.status === 'done' ? arrivals[item.toStatus] ?? 'Checking arrival' : 'Starting'
}

function hintOf(item, networks) {
    if (item.type !== 'bridge' && item.status !== 'done') return `${statusNames[item.status] ?? item.status} · ${plainHint(item, networks)}`
    return plainHint(item, networks)
}

function plainHint(item, networks) {
    if (item.type === 'bridge') return `To ${networks.find(network => network.chainId === item.toChainId)?.name ?? 'another network'} · ${arrivalOf(item)}`
    if (item.type === 'swap') return `To: ${labelOf(item.toAsset)}`
    if (item.type === 'approve') return `For swapping ${labelOf(item.asset)}`
    return `${item.direction === 'in' ? 'From' : 'To'}: ${item.peer ? shortAddress(item.peer) : 'Unknown'}`
}

function Details({ item, wallet, network, networks, onBack }) {
    const bridge = item.type === 'bridge'
    const target = networks.find(({ chainId }) => chainId === item.toChainId)
    const incoming = item.direction === 'in'
    const amount = units(item, item.amount)
    const own = network ? addressOn(wallet, network) ?? wallet.address : wallet.address
    const plain = !isSwap(item) && item.type !== 'approve'
    let net = 'Not final yet'
    if (item.status === 'done' && incoming) net = '+' + amount
    else if (item.status !== 'pending' && item.feeExact && plain) {
        const fees = BigInt(item.networkFee) + BigInt(item.serviceFee)
        if (item.status === 'failed') net = fees ? '−' + units(item, fees, item.feeAsset) : 'No change'
        else net = item.feeAsset === item.asset ? '−' + units(item, BigInt(item.amount) + fees)
            : '−' + amount + (fees ? ' − ' + units(item, fees, item.feeAsset) : '')
    } else if (item.status !== 'pending') net = 'Unavailable'
    const feeName = item.feeExact ? 'Network fee' : 'Network fee (at most)'
    const fields = [
        ['Status', bridge ? arrivalOf(item) : statusNames[item.status] ?? item.status],
        ['Time', new Date(item.createdAt).toLocaleString()],
        ['From', incoming ? item.peer || 'Unknown' : own], ['To', bridge && target ? addressOn(wallet, target) ?? 'Unknown' : incoming ? own : item.peer || 'Unknown'],
        ['Transaction hash', item.hash || 'Not available yet'], ...(item.type === 'approve' ? [] : [['Amount', amount]]),
        ['Network', network?.name ?? item.chainId], ...(incoming ? [] : [[feeName, units(item, item.networkFee, item.feeAsset)], ['Service fee', BigInt(item.serviceFee ?? 0) > 0n ? units(item, item.serviceFee, item.feeAsset) : 'Free']]),
        ...(plain ? [['Net wallet change', net]] : []), ...(bridge ? [['To network', target?.name ?? item.toChainId], [item.toStatus === 'done' ? 'Received' : 'You get', units(item, item.toAmount, item.toAsset, item.toChainId)], ['Swap service', 'Across'], ...(item.toHash ? [['Second transaction', item.toHash]] : [])] : []), ...(item.type === 'swap' && item.status !== 'failed' ? [['Expected to receive', units(item, item.toAmount, item.toAsset)]] : []), ...(item.memo ? [[network?.kind === 'ripple' ? 'Destination tag' : network?.kind === 'ton' ? 'Comment' : 'Memo', item.memo]] : []),
    ]
    return <><ScreenHeader title="Transaction details" onBack={onBack} />
        <dl className={styles.details}>{fields.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        {network && item.hash && <a className={styles.explorer} href={transferLink(item.chainId, item.hash)} target="_blank" rel="noreferrer">View in Explorer ↗</a>}
        {bridge && target && item.toStatus === 'done' && item.toHash && <a className={styles.explorer} href={transferLink(item.toChainId, item.toHash)} target="_blank" rel="noreferrer">View arrival in Explorer ↗</a>}
    </>
}

export default function HistoryPage({ wallet, networks, symbol, onBack }) {
    const [tab, setTab] = useState('All')
    const [opened, setOpened] = useState(null)
    const { items, more, ready, busy, error, loadMore } = useHistory(wallet.id, { asset: symbol })
    const networkOf = item => networks.find(network => network.chainId === item.chainId)
    const selected = opened && (items.find(item => item.id === opened.id) ?? opened)
    if (selected) return <div className={styles.page}><Details item={selected} wallet={wallet} network={networkOf(selected)} networks={networks} onBack={() => setOpened(null)} /></div>
    const visible = tab === 'All' ? items : items.filter(isSwap)
    const days = new Map()
    for (const item of visible) {
        const label = dateLabel.format(item.createdAt)
        if (!days.has(label)) days.set(label, [])
        days.get(label).push(item)
    }
    return <div className={styles.page}>
        <ScreenHeader title="History" onBack={onBack} />
        <div className={styles.tabs}>{['All', 'Swaps'].map(name => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}</div>
        {[...days].map(([day, rows]) => <section key={day}><h3>{day}</h3>{rows.map(item => {
            const incoming = item.direction === 'in'
            return <button className={styles.row} key={item.id} onClick={() => setOpened(item)}>
                <CoinLogo symbol={item.asset} network={networkOf(item)} size={40} />
                <span className={styles.peer}><strong>{titleOf(item)}</strong><small>{hintOf(item, networks)}</small></span>
                <span className={item.status === 'failed' ? `${styles.amount} ${styles.failed}` : incoming ? styles.credit : styles.amount}>{item.type === 'approve' ? '' : `${incoming ? '+' : '−'}${units(item, item.amount)}`}{isSwap(item) && item.status !== 'failed' && <small>+{units(item, item.toAmount, item.toAsset, item.toChainId || item.chainId)}</small>}</span>
            </button>
        })}</section>)}
        {error && <p role="alert">{error}</p>}
        {!error && !ready && <p>Loading…</p>}
        {!error && ready && !visible.length && <p>{tab === 'All' ? 'No transactions yet' : 'No recorded swaps'}</p>}
        {more && <button className={styles.explorer} disabled={busy} onClick={loadMore}>{busy ? 'Loading…' : 'Show older'}</button>}
    </div>
}
