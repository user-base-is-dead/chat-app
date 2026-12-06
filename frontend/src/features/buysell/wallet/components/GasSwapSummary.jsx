import Spinner from '../../../../components/Spinner/Spinner'
import { fullAmount } from '../crypto/amounts'
import styles from './GasSwapSummary.module.css'

function GasSwapSummary({ gas, network, decimals, source, slippage, edited, locked = false, onCalculate, disabled }) {
    return (
        <section className={styles.summary} aria-label="Gas for your payment">
            <strong>Gas for your payment</strong>
            <p className={styles.hint}>{locked ? 'The amount is set for this payment and cannot be edited.' : 'The suggested amount accounts for swap costs and your allowed price change.'}</p>
            {gas.busy && <p className={styles.status} role="status"><Spinner size={16} />Calculating gas amount…</p>}
            {gas.error && !gas.busy && <p className={styles.error} role="status">{gas.error}</p>}
            {edited && <p className={styles.hint}>Amount edited. Recalculate for a new gas suggestion. Current fees are checked again before confirmation.</p>}
            {gas.amount && !gas.busy && !edited ? (
                <dl className={styles.rows}>
                    <div><dt>{locked ? 'Swap amount' : 'Suggested input'}</dt><dd>{fullAmount(gas.amount, source.decimals)} {source.symbol}</dd></div>
                    <div><dt>Needed after swap costs</dt><dd>{fullAmount(gas.needed, decimals)} {network.native}</dd></div>
                    <div><dt>Swap network fee (at most)</dt><dd>{fullAmount(gas.fees.total, decimals)} {network.native}</dd></div>
                    <div><dt>Minimum received</dt><dd>{fullAmount(gas.quote.least, decimals)} {network.native}</dd></div>
                    <div><dt>Allowed price change</dt><dd>{slippage / 100}%</dd></div>
                </dl>
            ) : null}
            <p className={styles.hint}>Price-change allowance is not an extra charge. Ordinary swaps still need their network fee upfront.</p>
            {(!locked || gas.error) && <button type="button" className={styles.calculate} onClick={onCalculate} disabled={disabled || gas.busy}>{locked ? 'Retry calculation' : 'Recalculate gas amount'}</button>}
        </section>
    )
}

export default GasSwapSummary
