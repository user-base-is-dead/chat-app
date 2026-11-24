import styles from './FeeLines.module.css'
import { fullAmount } from '../crypto/amounts'
import { coinOf, labelOf } from '../crypto/coins'

function FeeLines({ prepared, from, to }) {
    const { network, symbol, decimals } = prepared
    const native = coinOf(network.chainId, network.native)
    const lines = prepared.gasless
        ? [
            ['They get', `${fullAmount(prepared.amount, decimals)} ${symbol}`],
            ['Network fee', `${fullAmount(prepared.networkFee, decimals)} ${symbol}`],
            ['Civenth fee', prepared.serviceFee > 0n ? `${fullAmount(prepared.serviceFee, decimals)} ${symbol}` : 'Free'],
        ]
        : [['Network fee (at most)', `${fullAmount(prepared.fee, native.decimals)} ${network.native}`]]

    return (
        <dl className={styles.lines}>
            <div><dt>From</dt><dd>{from}</dd></div>
            <div><dt>To</dt><dd>{to}</dd></div>
            <div><dt>Network</dt><dd>{network.name}</dd></div>
            {prepared.memo && <div><dt>{network.kind === 'ripple' ? 'Destination tag' : network.kind === 'ton' ? 'Comment' : 'Memo'}</dt><dd>{prepared.memo}</dd></div>}
            {lines.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            {prepared.gasless && <div className={styles.total}><dt>Total</dt><dd>{fullAmount(prepared.amount + prepared.fee, decimals)} {labelOf(symbol)}</dd></div>}
        </dl>
    )
}

export default FeeLines
