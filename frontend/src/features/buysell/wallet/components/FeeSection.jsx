import styles from './FeeSection.module.css'
import Spinner from '../../../../components/Spinner/Spinner'
import { dollars, shortAmount, toNumber } from '../crypto/amounts'
import { coinOf } from '../crypto/coins'

function costText(amount, symbol, decimals, prices) {
    const price = prices?.[symbol]?.price
    const value = price ? ` (≈ ${dollars(toNumber(amount, decimals) * price)})` : ''
    return `${shortAmount(amount, decimals)} ${symbol}${value}`
}

function FeeSection({ network, fee, mode, onMode, prices, waiting, onSwap }) {
    const { native } = network
    const nativeDecimals = coinOf(network.chainId, native).decimals
    const usdtDecimals = fee.choices ? coinOf(network.chainId, 'USDT').decimals : 0
    const nativeShort = fee.native?.error?.code === 'need_native' ? fee.native.error : null

    const nativeText = () => {
        if (!fee.native) return null
        if (fee.native.prepared) return costText(fee.native.prepared.fee, native, nativeDecimals, prices)
        if (nativeShort?.fee) return costText(nativeShort.fee, native, nativeDecimals, prices)
        return null
    }

    const usdtText = () => {
        if (!fee.gasless) return null
        if (fee.gasless.prepared) return costText(fee.gasless.prepared.fee, 'USDT', usdtDecimals, prices)
        if (fee.gasless.prepared === null) return 'Not available right now'
        return fee.gasless.error.message
    }

    const value = (text) => (fee.checking ? <Spinner size={14} /> : text ?? '–')
    const usdtReady = Boolean(fee.gasless?.prepared)
    const problem = mode === 'native' && fee.native?.error && !nativeShort ? fee.native.error.message : ''

    return (
        <section className={styles.section} aria-label="Network fee">
            <span className={styles.title}>Network fee</span>
            {!fee.shown ? <p className={styles.waiting}>{waiting}</p> : fee.choices ? (
                <div className={styles.options} role="radiogroup" aria-label="Pay the fee with">
                    <button type="button" role="radio" aria-checked={mode === 'native'} className={styles.option} onClick={() => onMode('native')}>
                        <span className={styles.dot} />
                        <span className={styles.label}>Pay fee in {native}</span>
                        <span className={styles.value}>{value(nativeText())}</span>
                    </button>
                    <button type="button" role="radio" aria-checked={mode === 'usdt'} className={styles.option} onClick={() => onMode('usdt')} disabled={!usdtReady}>
                        <span className={styles.dot} />
                        <span className={styles.label}>Pay fee in USDT</span>
                        <span className={styles.value}>{value(usdtText())}</span>
                    </button>
                </div>
            ) : (
                <div className={styles.single}>
                    <span className={styles.label}>Paid in {native}</span>
                    <span className={styles.value}>{value(nativeText())}</span>
                </div>
            )}
            {fee.shown && fee.choices && !fee.checking && !usdtReady && <p className={styles.waiting}>USDT fee payment is currently unavailable. Network fees still need to be covered in {native}.</p>}
            {fee.shown && !fee.checking && problem && <p className={styles.problem}>{problem}</p>}
            {fee.shown && !fee.checking && mode === 'native' && nativeShort && (
                <div className={styles.short}>
                    <p className={styles.problem}>{nativeShort.message}</p>
                    <button type="button" className={styles.swap} onClick={onSwap}>Swap for {native}</button>
                </div>
            )}
        </section>
    )
}

export default FeeSection
