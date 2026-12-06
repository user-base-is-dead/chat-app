import { useState } from 'react'
import Spinner from '../../../../components/Spinner/Spinner'
import styles from './CoinPage.module.css'
import CoinLogo from '../components/CoinLogo'
import MarketGraph from '../components/MarketGraph'
import ScreenHeader from '../components/ScreenHeader'
import { HistoryIcon, ReceiveIcon, SendOutIcon } from '../components/WalletIcons'
import { balanceDollars, fullAmount, percentText, priceText } from '../crypto/amounts'
import { coinName, labelOf } from '../crypto/coins'
import { exactHoldings, holdingsOf, isLoaded } from '../crypto/holdings'
import { useRange } from '../usePrices'

const ranges = [
    { id: '1h', label: '1H', past: 'past hour' },
    { id: '1d', label: '1D', past: 'past day' },
    { id: '1w', label: '1W', past: 'past week' },
    { id: '1m', label: '1M', past: 'past month' },
    { id: 'all', label: 'All', past: 'all time' },
]

function CoinPage({ symbol, networks, balances, prices, marks, onMark, onOpen, onBack }) {
    const [range, setRange] = useState('1d')
    const [point, setPoint] = useState(null)
    const live = prices[symbol] ?? null
    const { points, ready } = useRange(symbol, range, live)
    const price = live?.price ?? null
    const start = points[0]?.price
    const shown = point?.price ?? price
    const percent = start && shown ? ((shown - start) / start) * 100 : null
    const rising = !start || !price || price >= start
    const up = percent === null || percent >= 0
    const holdings = holdingsOf(balances, symbol, networks)
    const many = holdings.length > 10
    const total = holdings.reduce((sum, item) => sum + item.number, 0)

    const choose = (id) => {
        setPoint(null)
        setRange(id)
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title={labelOf(symbol)} onBack={onBack}>
                <CoinLogo symbol={symbol} size={34} />
            </ScreenHeader>

            <div className={styles.price}>
                <span className={styles.big}>{priceText(shown)}</span>
                {percent !== null && (
                    <span className={up ? `${styles.change} ${styles.up}` : `${styles.change} ${styles.down}`}>
                        <span className={up ? styles.arrow : `${styles.arrow} ${styles.arrowDown}`} />
                        {percentText(percent)} {ranges.find((item) => item.id === range).past}
                    </span>
                )}
            </div>

            {points.length > 1
                ? <MarketGraph key={range} points={points} range={range} rising={rising} onPoint={setPoint} />
                : <p className={styles.empty}>{ready ? 'The price graph is not available right now' : 'Loading…'}</p>}

            <div className={styles.ranges} role="group" aria-label="Graph time">
                {ranges.map(({ id, label }) => (
                    <button key={id} type="button" aria-pressed={range === id} className={range === id ? `${styles.range} ${styles.rangeActive}` : styles.range} onClick={() => choose(id)}>{label}</button>
                ))}
            </div>

            <div className={styles.actions}>
                <button className={styles.primary} type="button" onClick={() => onOpen('send')}><SendOutIcon />Send</button>
                <button className={styles.plain} type="button" onClick={() => onOpen('receive')}><ReceiveIcon />Receive</button>
                <button className={styles.plain} type="button" onClick={() => onOpen('history')}><HistoryIcon />History</button>
            </div>

            <div className={styles.marks}>
                <button type="button" aria-pressed={marks[symbol] === 'favourite'} onClick={() => onMark(symbol, marks[symbol] === 'favourite' ? '' : 'favourite')}>{marks[symbol] === 'favourite' ? '★ Favourite' : '☆ Add to favourites'}</button>
                <button type="button" aria-pressed={marks[symbol] === 'hidden'} onClick={() => onMark(symbol, marks[symbol] === 'hidden' ? '' : 'hidden')}>{marks[symbol] === 'hidden' ? 'Show in list' : 'Hide from list'}</button>
            </div>

            <section className={styles.holdings}>
                <div className={styles.sum}>
                    <span className={styles.sumName}>{coinName(symbol)}</span>
                    <span className={styles.sumEnd}>
                        <span className={styles.sumBig}>{isLoaded(balances) ? exactHoldings(holdings) : <Spinner size={14} />} {labelOf(symbol)}</span>
                        <span className={styles.hint}>{!isLoaded(balances) ? <Spinner size={11} /> : price ? balanceDollars(total * price) : '–'}</span>
                    </span>
                </div>
                {holdings.filter((item) => !many || item.amount > 0n || !item.network.extra).map(({ network, decimals, amount, number, known }) => (
                    <div key={network.chainId} className={styles.network}>
                        <CoinLogo symbol={symbol} network={network} size={36} />
                        <span className={styles.networkName}>{network.name}</span>
                        <span className={styles.sumEnd}>
                            <span>{known ? fullAmount(amount, decimals) : balances?.[network.chainId]?.failed ? '–' : <Spinner size={13} />}</span>
                            <span className={styles.hint}>{known && price ? balanceDollars(number * price) : !known && !balances?.[network.chainId]?.failed ? <Spinner size={11} /> : '–'}</span>
                        </span>
                    </div>
                ))}
            </section>
        </div>
    )
}

export default CoinPage
