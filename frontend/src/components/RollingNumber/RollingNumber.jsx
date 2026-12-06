import styles from './RollingNumber.module.css'

const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']

function RollingNumber({ text }) {
    const chars = [...text]
    return (
        <span className={styles.number} aria-label={text}>
            {chars.map((char, index) => {
                const place = chars.length - index
                const value = digits.indexOf(char)
                if (value < 0) return <span key={`${place}${char}`} className={styles.sign} aria-hidden="true">{char}</span>
                return (
                    <span key={place} className={styles.digit} aria-hidden="true">
                        <span className={styles.strip} style={{ transform: `translateY(${-value * 10}%)` }}>
                            {digits.map((digit) => <span key={digit}>{digit}</span>)}
                        </span>
                    </span>
                )
            })}
        </span>
    )
}

export default RollingNumber
