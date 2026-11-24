import { useState } from 'react'
import styles from '../pages/WalletForm.module.css'
import Spinner from '../../../../components/Spinner/Spinner'
import ScreenHeader from './ScreenHeader'
import { outcomeOf, repeat, Unconfirmed } from '../crypto/submission'

const messages = {
    '': 'The server or the network did not answer in time. The transfer may already be on its way, so do not start it again before checking.',
    missing: 'The network has not received this transfer. You can send the same signed transfer again. It can only go through once.',
    unsure: 'The network does not show this transfer yet. It can take a few minutes. Sending the same signed transfer again is safe, it can only go through once.',
    waiting: 'The network has this transfer and is confirming it. Do not send it again.',
    done: 'This transfer is confirmed.',
    failed: 'This transfer failed. The amount did not leave your wallet. A network fee may still have been taken.',
}

function UnconfirmedStep({ attempt, title, onBack, onHistory, onRestart }) {
    const [outcome, setOutcome] = useState('')
    const [busy, setBusy] = useState('')
    const [error, setError] = useState('')
    const settled = outcome === 'done' || outcome === 'waiting'
    const permission = attempt.type === 'approve'

    const run = async (kind, action) => {
        if (busy) return
        setBusy(kind)
        setError('')
        try {
            setOutcome(await action())
        } catch (err) {
            setError(err instanceof Unconfirmed ? 'Still no answer. Check the status again in a moment.' : err.message)
            if (err.code === 'transfer_rejected') setOutcome('failed')
        } finally {
            setBusy('')
        }
    }

    const check = () => run('check', () => outcomeOf(attempt))
    const sendAgain = () => run('send', async () => {
        await repeat(attempt)
        return 'waiting'
    })

    return (
        <div className={styles.page}>
            <ScreenHeader title={title} onBack={onBack} />
            <div className={styles.form}>
                <div className={styles.box}>
                    <span className={styles.boxTitle}>{settled ? 'Sent' : outcome === 'failed' ? 'Failed' : 'Not confirmed yet'}</span>
                    <span className={styles.hint} role="status">{messages[outcome]}</span>
                    <span className={styles.fullAddress}>{attempt.hash}</span>
                </div>
                {error && <p className={styles.error} role="alert">{error}</p>}
                {!settled && outcome !== 'failed' && <button className={styles.primary} type="button" disabled={Boolean(busy)} onClick={check}>{busy === 'check' ? <Spinner size={20} /> : 'Check status'}</button>}
                {(outcome === 'missing' || outcome === 'unsure') && <button className={styles.max} type="button" disabled={Boolean(busy)} onClick={sendAgain}>{busy === 'send' ? <Spinner size={18} /> : 'Send the same transfer again'}</button>}
                {settled && !permission && <button className={styles.primary} type="button" onClick={onHistory}>Open History</button>}
                {((settled && permission) || outcome === 'failed') && <button className={styles.primary} type="button" onClick={onRestart}>{permission && settled ? 'Back to swap' : 'Start again'}</button>}
            </div>
        </div>
    )
}

export default UnconfirmedStep
