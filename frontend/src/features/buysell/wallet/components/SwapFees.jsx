import { shortAmount } from '../crypto/amounts'
import { coinOf } from '../crypto/coins'

function SwapFees({ fees, network }) {
    const text = (amount) => `${shortAmount(amount, coinOf(network.chainId, network.native).decimals)} ${network.native}`
    const rows = fees.count > 0
        ? [
            ['Permission fee (at most)', `${text(fees.permission)}${fees.count > 1 ? ` × ${fees.count}` : ''}`],
            ['Swap network fee (at most)', text(fees.action)],
            ['Total network fee (at most)', text(fees.total)],
        ]
        : [['Network fee (at most)', text(fees.total)]]

    return rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)
}

export default SwapFees
