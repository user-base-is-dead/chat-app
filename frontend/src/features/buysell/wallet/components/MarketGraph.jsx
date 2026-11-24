import { useRef, useState } from 'react'
import styles from './MarketGraph.module.css'
import { priceText } from '../crypto/amounts'

const TOP = 12
const BOTTOM = 88

const formats = {
    '1h': { hour: 'numeric', minute: '2-digit' },
    '1d': { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
    '1w': { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
    '1m': { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
    all: { day: 'numeric', month: 'short', year: 'numeric' },
}

const clamp = (value, low, high) => Math.min(Math.max(value, low), high)

function MarketGraph({ points, range, rising, onPoint }) {
    const area = useRef(null)
    const [chosenAt, setChosenAt] = useState(null)
    const prices = points.map((point) => point.price)
    const low = Math.min(...prices)
    const high = Math.max(...prices)
    const from = points[0].at
    const span = Math.max(points.at(-1).at - from, 1)
    const xOf = (point) => ((point.at - from) / span) * 100
    const yOf = (point) => (high === low ? 50 : BOTTOM - ((point.price - low) / (high - low)) * (BOTTOM - TOP))
    const line = points.map((point, i) => `${i ? 'L' : 'M'}${xOf(point).toFixed(3)} ${yOf(point).toFixed(3)}`).join('')
    const timeOf = (point) => new Date(point.at).toLocaleString([], formats[range])
    const chosen = chosenAt === null ? null : points.find((point) => point.at === chosenAt) ?? null
    const marked = chosen ?? points.at(-1)
    const extremes = high === low ? [] : [
        { name: 'High', point: points[prices.indexOf(high)], className: styles.high },
        { name: 'Low', point: points[prices.indexOf(low)], className: styles.low },
    ]

    const follow = (e) => {
        const bounds = area.current.getBoundingClientRect()
        const x = ((e.clientX - bounds.left) / bounds.width) * 100
        let nearest = points[0]
        for (const point of points) {
            if (Math.abs(xOf(point) - x) < Math.abs(xOf(nearest) - x)) nearest = point
        }
        setChosenAt(nearest.at)
        onPoint(nearest)
    }

    const clear = () => {
        setChosenAt(null)
        onPoint(null)
    }

    return (
        <div className={rising ? `${styles.graph} ${styles.up}` : `${styles.graph} ${styles.down}`}>
            <div ref={area} className={styles.area} onPointerDown={follow} onPointerMove={follow} onPointerLeave={clear} onPointerCancel={clear}>
                <svg className={styles.plot} viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Price graph, now ${priceText(points.at(-1).price)}`}>
                    <path className={styles.fill} d={`${line}L100 100L0 100Z`} />
                    <path className={styles.line} d={line} />
                </svg>
                {!chosen && extremes.map(({ name, point, className }) => (
                    <span key={name} className={`${styles.extreme} ${className}`} style={{ left: `${clamp(xOf(point), 12, 88)}%`, top: `${yOf(point)}%` }}>{name} {priceText(point.price)}</span>
                ))}
                {chosen && (
                    <>
                        <span className={styles.cross} style={{ left: `${xOf(chosen)}%` }} />
                        <span className={styles.tip} style={{ left: `${clamp(xOf(chosen), 22, 78)}%` }}>
                            <strong>{priceText(chosen.price)}</strong>
                            {timeOf(chosen)}
                        </span>
                    </>
                )}
                <span className={styles.dot} style={{ left: `${xOf(marked)}%`, top: `${yOf(marked)}%` }} />
            </div>
            <div className={styles.times}>
                <span>{timeOf(points[0])}</span>
                <span>Now</span>
            </div>
        </div>
    )
}

export default MarketGraph
