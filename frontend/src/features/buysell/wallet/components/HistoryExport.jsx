import { useState } from 'react'
import Spinner from '../../../../components/Spinner/Spinner'
import { getActivity, getSummary } from '../api/wallets'
import ChoicePicker from './ChoicePicker'
import styles from './HistoryExport.module.css'

const periods = [
    { value: 'months', label: 'Last N months' },
    { value: 'dates', label: 'Custom dates' },
    { value: 'all', label: 'All time' },
]

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function monthStart(months) {
    const now = new Date()
    const first = new Date(now.getFullYear(), now.getMonth() - months, 1)
    const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
    first.setDate(Math.min(now.getDate(), lastDay))
    return first.getTime()
}

async function allActivity(walletId, range) {
    const items = []
    let cursor = {}
    for (;;) {
        const page = await getActivity(walletId, { ...range, ...cursor, fees: 1 })
        items.push(...page.items)
        if (!page.more) return items
        if (!page.items.length) throw new Error('History export received an incomplete page.')
        const last = page.items.at(-1)
        if (last.createdAt === cursor.beforeAt && last.id === cursor.beforeId) {
            throw new Error('History export could not load older transactions.')
        }
        cursor = { beforeAt: last.createdAt, beforeId: last.id }
    }
}

export default function HistoryExport({ id, open, wallet, networks, formatTransaction, formatAmount }) {
    const [period, setPeriod] = useState('months')
    const [months, setMonths] = useState('3')
    const [start, setStart] = useState('')
    const [end, setEnd] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')

    const download = async (event) => {
        event.preventDefault()
        if (busy) return
        const from = period === 'dates' ? new Date(start + 'T00:00:00').getTime()
            : period === 'months' ? monthStart(Number(months)) : undefined
        const to = period === 'dates' ? new Date(end + 'T23:59:59.999').getTime() : Date.now()
        if (period === 'dates' && (!Number.isFinite(from) || !Number.isFinite(to) || from > to || from <= 0)) {
            setError('Choose a valid date range after January 1, 1970.')
            return
        }
        setBusy(true)
        setError('')
        try {
            const range = { from, to }
            const [items, summary, { downloadHistoryPdf }] = await Promise.all([
                allActivity(wallet.id, range),
                getSummary(wallet.id, range),
                import('../historyPdf'),
            ])
            const label = from ? dateFormat.format(from) + ' – ' + dateFormat.format(to) : 'All time'
            const totals = new Map()
            const add = (row, asset, amount, index) => {
                const raw = BigInt(amount ?? 0)
                if (!raw || !asset) return
                const key = row.chainId + ':' + asset
                if (!totals.has(key)) totals.set(key, { row, asset, amounts: [0n, 0n, 0n] })
                totals.get(key).amounts[index] += raw
            }
            for (const row of summary.rows) {
                add(row, row.asset, row.received, 0)
                add(row, row.asset, row.sent, 1)
            }

            const charged = new Set()
            let feesIncomplete = false
            const transactions = items.map(item => {
                if (item.reportFeeUnavailable || (item.direction === 'out' && !item.feeExact && !item.reportFeePaidByOther && item.status !== 'pending')) {
                    feesIncomplete = true
                }
                if (!item.feeExact || !item.feeAsset) return formatTransaction(item)
                const key = item.reportFeeFromReceipt ? `${item.chainId}:${item.hash}` : item.id
                if (charged.has(key)) return formatTransaction({ ...item, reportFeeAlreadyListed: true })
                charged.add(key)
                add(item, item.feeAsset, item.networkFee, 2)
                add(item, item.feeAsset, item.serviceFee, 2)
                return formatTransaction(item)
            })
            const rows = [...totals.values()].map(({ row, asset, amounts }) => [
                networks.find(network => network.chainId === row.chainId)?.name ?? String(row.chainId),
                ...amounts.map(amount => amount ? formatAmount(row, amount, asset) : '—'),
            ])
            await downloadHistoryPdf(wallet.name, label, rows, transactions, feesIncomplete)
        } catch (err) {
            setError(err.message || 'Could not download the transaction history.')
        } finally {
            setBusy(false)
        }
    }

    return <div id={id} hidden={!open}>
        {open && <form className={styles.form} onSubmit={download}>
            <fieldset className={styles.period} disabled={busy}>
                <legend>Period</legend>
                <ChoicePicker label="Period" options={periods} chosen={period}
                    onChoose={value => { setPeriod(value); setError('') }} />
            </fieldset>
            {period === 'months' && <label>Number of months
                <input type="number" min="1" max="1200" required value={months} onChange={event => setMonths(event.target.value)} disabled={busy} />
            </label>}
            {period === 'dates' && <div className={styles.dates}>
                <label>From<input type="date" min="1970-01-02" max={end || undefined} required value={start} onChange={event => setStart(event.target.value)} disabled={busy} /></label>
                <label>To<input type="date" min={start || '1970-01-02'} required value={end} onChange={event => setEnd(event.target.value)} disabled={busy} /></label>
            </div>}
            {error && <p role="alert">{error}</p>}
            <button className={styles.download} type="submit" disabled={busy} aria-busy={busy}>
                {busy && <Spinner size={16} />}<span>{busy ? 'Generating PDF' : 'Download'}</span>
            </button>
        </form>}
    </div>
}
