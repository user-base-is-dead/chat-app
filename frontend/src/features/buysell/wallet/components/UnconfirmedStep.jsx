import { useEffect, useState } from 'react'
import styles from '../pages/WalletForm.module.css'
import PaymentButton from './PaymentButton'
import ScreenHeader from './ScreenHeader'
import { outcomeOf, repeat, Unconfirmed } from '../crypto/submission'
import { usePaymentOperation } from '../usePaymentOperation'

const messages = {
    '': 'The network response is delayed. Check this transaction ID to find out whether it went through.',
    missing: 'We could not find this transaction yet. It may still appear on the network.',
    unsure: 'This transaction was recorded. The network has yet to confirm its status.',
    waiting: 'The network has this transaction and is waiting for confirmation.',
    done: 'The network confirmed this transaction.',
    failed: 'The network reported a failure. A network fee may still have been taken.',
}

function UnconfirmedStep({ attempt, title, onBack, onHistory, onRestart }) {
    const [outcome, setOutcome] = useState('')
    const [busy, setBusy] = useState('Checking status…')
    const [error, setError] = useState('')
    const operation = usePaymentOperation()
    const settled = outcome === 'done' || outcome === 'failed'
    const permission = attempt.type === 'approve'
    const exactRetry = attempt.send && (outcome === 'missing' || outcome === 'unsure')

    useEffect(() => {
        let active = true
        outcomeOf(attempt).then(status => {
            if (active) setOutcome(status)
        }).catch(() => {
            if (active) setError('Could not check the status. Try again when the connection is available.')
        }).finally(() => {
            if (active) setBusy('')
        })
        return () => { active = false }
    }, [attempt])

    const run = (kind, action) => {
        if (busy) return
        void operation.run(async () => {
            setBusy(kind)
            setError('')
            try {
                setOutcome(await action())
            } catch (err) {
                setError(err instanceof Unconfirmed ? 'The response is still delayed. Check the status again in a moment.' : err.message)
            } finally {
                setBusy('')
            }
        })
    }

    const check = () => run('Checking status…', () => outcomeOf(attempt))
    const sendAgain = () => run('Resubmitting same transaction…', async () => {
        await repeat(attempt)
        return outcomeOf(attempt)
    })

    return (
        <div className={styles.page}>
            <ScreenHeader title={title} onBack={onBack} />
            <div className={styles.form}>
                <div className={styles.box}>
                    <span className={styles.boxTitle}>{outcome === 'done' ? 'Confirmed' : outcome === 'failed' ? 'Failed' : 'Pending confirmation'}</span>
                    <span className={styles.hint} role="status">{permission && outcome === 'done' ? 'Permission confirmed. Review the swap again to continue.' : messages[outcome]}</span>
                    <span className={styles.transactionId}>{permission ? 'Permission transaction ID' : 'Transaction ID'}<strong>{attempt.hash}</strong></span>
                </div>
                {error && <p className={styles.error} role="alert">{error}</p>}
                {!settled && <PaymentButton type="button" onClick={check} busy={busy}>Check status</PaymentButton>}
                {exactRetry && <button className={styles.paymentSecondary} type="button" disabled={Boolean(busy)} onClick={sendAgain}>Resubmit same transaction</button>}
                {onHistory && <button className={styles.paymentSecondary} type="button" disabled={Boolean(busy)} onClick={onHistory}>Open History</button>}
                {(outcome === 'failed' || (outcome === 'done' && permission)) && <PaymentButton type="button" onClick={onRestart}>Review again</PaymentButton>}
            </div>
        </div>
    )
}

export default UnconfirmedStep
