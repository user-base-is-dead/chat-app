import { useRef, useState } from 'react'
import styles from './BalanceGraph.module.css'

const WIDTH = 160
const HEIGHT = 64
const PAD = 6

function place(points) {
    const from = points[0].at
    const span = Math.max(points.at(-1).at - from, 1)
    const values = points.map((point) => point.value)
    const low = Math.min(...values)
    const range = Math.max(...values) - low
    const usable = WIDTH - PAD * 2
    return points.map((point) => ({
        x: PAD + ((point.at - from) / span) * usable,
        y: range === 0 ? HEIGHT / 2 : HEIGHT - PAD - ((point.value - low) / range) * (HEIGHT - PAD * 2),
    }))
}

function BalanceGraph({ points, rising, label, onPoint }) {
    const area = useRef(null)
    const [chosenAt, setChosenAt] = useState(null)
    const placed = place(points)
    const line = placed.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
    const last = placed.at(-1)
    const chosen = chosenAt === null ? null : placed[points.findIndex((point) => point.at === chosenAt)] ?? null
    const marked = chosen ?? last

    const follow = (e) => {
        const bounds = area.current.getBoundingClientRect()
        const x = ((e.clientX - bounds.left) / bounds.width) * WIDTH
        let nearest = 0
        placed.forEach((point, i) => {
            if (Math.abs(point.x - x) < Math.abs(placed[nearest].x - x)) nearest = i
        })
        setChosenAt(points[nearest].at)
        onPoint(points[nearest])
    }

    const clear = () => {
        setChosenAt(null)
        onPoint(null)
    }

    return (
        <svg
            ref={area}
            className={rising ? `${styles.graph} ${styles.up}` : `${styles.graph} ${styles.down}`}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="img"
            aria-label={label}
            onPointerDown={follow}
            onPointerMove={follow}
            onPointerLeave={clear}
            onPointerCancel={clear}
        >
            <path className={styles.fill} d={`${line}L${last.x.toFixed(1)} ${HEIGHT}L${placed[0].x.toFixed(1)} ${HEIGHT}Z`} />
            {chosen && <line className={styles.cross} x1={chosen.x} x2={chosen.x} y1="0" y2={HEIGHT} />}
            <path className={styles.line} d={line} />
            <circle className={styles.dot} cx={marked.x} cy={marked.y} r="4" />
        </svg>
    )
}

export default BalanceGraph
