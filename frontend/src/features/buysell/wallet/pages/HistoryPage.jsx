import { useId, useState } from 'react'
import Spinner from '../../../../components/Spinner/Spinner'
import styles from './HistoryPage.module.css'
import CoinLogo from '../components/CoinLogo'
import ScreenHeader from '../components/ScreenHeader'
import { fullAmount, shortAddress, shortAmount } from '../crypto/amounts'
import { coinOf, labelOf } from '../crypto/coins'
import { addressOn, transferLink } from '../crypto/networks'
import { services } from '../crypto/routes'
import HistoryExport from '../components/HistoryExport'
import { ReceiveIcon, SendOutIcon, ShieldIcon, SwapIcon } from '../components/WalletIcons'
import { useHistory } from '../useHistory'

const dateLabel = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

function units(item, raw, asset = item.asset, chainId = item.chainId) {
    const coin = coinOf(chainId, asset)
    if (raw == null) return 'Unavailable'
    return coin ? fullAmount(BigInt(raw), coin.decimals) + ' ' + labelOf(asset) : `${raw} base units (${labelOf(asset)})`
}

function shortUnits(raw, asset, chainId) {
    const coin = coinOf(chainId, asset)
    if (raw == null) return ''
    return coin ? `${shortAmount(BigInt(raw), coin.decimals)} ${labelOf(asset)}` : labelOf(asset)
}

function kindOf(item) {
    if (isSwap(item)) return 'swap'
    if (item.type === 'approve') return 'permission'
    return item.direction === 'in' ? 'receive' : 'send'
}

const kindIcons = { swap: SwapIcon, permission: ShieldIcon, receive: ReceiveIcon, send: SendOutIcon }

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
    if (item.type === 'bridge') return `${labelOf(item.asset)} → ${labelOf(item.toAsset)} · ${networks.find(network => network.chainId === item.toChainId)?.name ?? 'another network'} · ${arrivalOf(item)}`
    if (item.type === 'swap') return `${labelOf(item.asset)} → ${labelOf(item.toAsset)}`
    return plainHint(item)
}

function plainHint(item) {
    if (item.type === 'swap') return `To: ${labelOf(item.toAsset)}`
    if (item.type === 'approve') return `For swapping ${labelOf(item.asset)}`
    return `${item.direction === 'in' ? 'From' : 'To'}: ${item.peer ? shortAddress(item.peer) : 'Unknown'}`
}

function transactionFields(item, wallet, network, networks) {
    const bridge = item.type === 'bridge'
    const target = networks.find(({ chainId }) => chainId === item.toChainId)
    const incoming = item.direction === 'in'
    const amount = units(item, item.amount)
    const own = network ? addressOn(wallet, network) ?? wallet.address : wallet.address
    const plain = !isSwap(item) && item.type !== 'approve'
    let net = 'Not final yet'
    if (item.status === 'done' && incoming) {
        net = '+' + amount
        if (item.reportFeeFromReceipt && !item.reportFeeAlreadyListed && BigInt(item.networkFee) > 0n)
            net += ' − ' + units(item, item.networkFee, item.feeAsset)
    }
    else if (item.status !== 'pending' && item.feeExact && !item.reportFeeAlreadyListed && plain) {
        const fees = BigInt(item.networkFee ?? 0) + BigInt(item.serviceFee ?? 0)
        if (item.status === 'failed') net = fees ? '−' + units(item, fees, item.feeAsset) : 'No change'
        else net = item.feeAsset === item.asset ? '−' + units(item, BigInt(item.amount) + fees)
            : '−' + amount + (fees ? ' − ' + units(item, fees, item.feeAsset) : '')
    } else if (item.status !== 'pending') net = 'Unavailable'
    const feeName = item.networkFee == null || item.feeExact ? 'Network fee' : 'Network fee (at most)'
    const networkFee = item.reportFeeAlreadyListed ? 'Listed on another record for this transaction'
        : item.reportFeePaidByOther ? 'Paid by another address'
            : units(item, item.networkFee, item.feeAsset)
    const serviceFee = item.serviceFee === '0' ? 'Free' : units(item, item.serviceFee, item.feeAsset)
    const feeFields = incoming
        ? item.reportFeeFromReceipt ? [[feeName, networkFee]] : []
        : [[feeName, networkFee], ['Service fee', serviceFee]]
    return [
        ['Status', statusNames[item.status] ?? item.status],
        ...(bridge ? [['Arrival status', arrivalOf(item)]] : []),
        ['Time', new Date(item.createdAt).toLocaleString()],
        ['From', incoming ? item.peer || 'Unknown' : own], ['To', bridge && target ? addressOn(wallet, target) ?? 'Unknown' : incoming ? own : item.peer || 'Unknown'],
        ['Transaction hash', item.hash || 'Not available yet'], ...(item.type === 'approve' ? [] : [['Amount', amount]]),
        ['Network', network?.name ?? item.chainId], ...feeFields,
        ...(plain ? [['Net wallet change', net]] : []), ...(bridge ? [['To network', target?.name ?? item.toChainId], [item.toStatus === 'done' ? 'Received' : 'You get', units(item, item.toAmount, item.toAsset, item.toChainId)], ['Swap service', services[item.route] ?? 'Outside service'], ...(item.toHash ? [['Second transaction', item.toHash]] : [])] : []), ...(item.type === 'swap' && item.status !== 'failed' ? [[item.outside ? 'Received' : 'Expected to receive', units(item, item.toAmount, item.toAsset)]] : []), ...(item.memo ? [[network?.kind === 'ripple' ? 'Destination tag' : network?.kind === 'ton' ? 'Comment' : 'Memo', item.memo]] : []),
    ]
}

function Details({ item, wallet, network, networks, onBack }) {
    const target = networks.find(({ chainId }) => chainId === item.toChainId)
    const fields = transactionFields(item, wallet, network, networks)
    return <><ScreenHeader title="Transaction details" onBack={onBack} />
        <dl className={styles.details}>{fields.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        {network && item.hash && <a className={styles.explorer} href={transferLink(item.chainId, item.hash)} target="_blank" rel="noreferrer">View in Explorer ↗</a>}
        {item.type === 'bridge' && target && item.toStatus === 'done' && item.toHash && <a className={styles.explorer} href={transferLink(item.toChainId, item.toHash)} target="_blank" rel="noreferrer">View arrival in Explorer ↗</a>}
    </>
}

export default function HistoryPage({ wallet, networks, allNetworks = networks, symbol, onBack }) {
    const [tab, setTab] = useState('All')
    const [opened, setOpened] = useState(null)
    const [exportOpen, setExportOpen] = useState(false)
    const exportId = useId()
    const { items, more, ready, busy, error, loadMore } = useHistory(wallet.id, {
        asset: symbol,
        kind: tab === 'Swaps' ? 'swaps' : undefined,
    })
    const networkOf = item => allNetworks.find(network => network.chainId === item.chainId)
    const selected = opened && (items.find(item => item.id === opened.id) ?? opened)
    if (selected) return <div className={styles.page}><Details item={selected} wallet={wallet} network={networkOf(selected)} networks={allNetworks} onBack={() => setOpened(null)} /></div>
    const days = new Map()
    for (const item of items) {
        const label = dateLabel.format(item.createdAt)
        if (!days.has(label)) days.set(label, [])
        days.get(label).push(item)
    }
    return <div className={styles.page}>
        <ScreenHeader title="History" onBack={onBack}>
            {!symbol && <button className={styles.exportAction} type="button" aria-expanded={exportOpen} aria-controls={exportId} onClick={() => setExportOpen(open => !open)}>Download PDF</button>}
        </ScreenHeader>
        {!symbol && <HistoryExport id={exportId} open={exportOpen} wallet={wallet} networks={allNetworks}
            formatTransaction={item => ({ title: titleOf(item), fields: [['Record ID', item.id], ['Asset', labelOf(item.asset)], ...transactionFields(item, wallet, networkOf(item), allNetworks)] })}
            formatAmount={(row, raw, asset) => units(row, raw, asset)} />}
        <div className={styles.tabs} role="group" aria-label="Transaction type">
            {['All', 'Swaps'].map(name => <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
        </div>
        <div className={styles.activity} aria-busy={!ready && !error}>
            {[...days].map(([day, rows]) => <section key={day}><h3>{day}</h3>{rows.map(item => {
                const incoming = item.direction === 'in'
                const kind = kindOf(item)
                const KindIcon = kindIcons[kind]
                const failed = item.status === 'failed'
                const status = item.status === 'pending' || failed ? item.status : ''
                const target = networkOf({ chainId: item.toChainId || item.chainId })
                return <button className={styles.row} type="button" key={item.id} onClick={() => setOpened(item)}>
                    {kind === 'swap'
                        ? <span className={styles.pairLogo}><CoinLogo symbol={item.asset} size={28} /><CoinLogo symbol={item.toAsset} network={target} size={28} /></span>
                        : <CoinLogo symbol={item.asset} network={networkOf(item)} size={40} />}
                    <span className={styles.peer}>
                        <strong><span className={`${styles.kind} ${styles[kind]}`}><KindIcon /></span>{titleOf(item)}</strong>
                        <small>{status && <span className={`${styles.status} ${styles[status]}`}>{statusNames[status]}</span>}{hintOf(item, allNetworks)}</small>
                    </span>
                    <span className={failed ? `${styles.amount} ${styles.failed}` : incoming ? `${styles.amount} ${styles.credit}` : styles.amount}>
                        {item.type !== 'approve' && <span>{incoming ? '+' : '−'}{shortUnits(item.amount, item.asset, item.chainId)}</span>}
                        {isSwap(item) && !failed && <span className={styles.credit}>+{shortUnits(item.toAmount, item.toAsset, item.toChainId || item.chainId)}</span>}
                    </span>
                </button>
            })}</section>)}
            {error && <p role="alert">{error}</p>}
            {!error && !ready && <div className={styles.empty}><Spinner size={24} /></div>}
            {!error && ready && !items.length && <p className={styles.empty}>{tab === 'All' ? 'No recorded transactions' : 'No recorded swaps'}</p>}
            {more && <button className={`${styles.explorer} ${styles.older}`} type="button" disabled={busy} aria-busy={busy} onClick={loadMore}>
                {busy && <Spinner size={16} />}<span>Show older</span>
            </button>}
        </div>
    </div>
}
