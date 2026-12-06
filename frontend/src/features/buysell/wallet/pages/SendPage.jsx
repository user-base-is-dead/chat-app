import { useState } from 'react'
import styles from './WalletForm.module.css'
import Input from '../../../../components/Input/Input'
import CoinList from '../components/CoinList'
import CoinLogo from '../components/CoinLogo'
import FeeLines from '../components/FeeLines'
import FeeSection from '../components/FeeSection'
import NetworkPicker from '../components/NetworkPicker'
import PaymentButton from '../components/PaymentButton'
import ScreenHeader from '../components/ScreenHeader'
import SendingPopup from '../components/SendingPopup'
import UnconfirmedStep from '../components/UnconfirmedStep'
import { sendGasless, sendTransfer } from '../api/wallets'
import { fullAmount, parseAmount, shortAddress } from '../crypto/amounts'
import { coinOf, labelOf, networksOf } from '../crypto/coins'
import { prepareGasless, signGasless } from '../crypto/gasless'
import { amountOn } from '../crypto/holdings'
import { unlockPhrase } from '../crypto/keys'
import { addressOn } from '../crypto/networks'
import { sameAddress } from '../crypto/others/addressForms'
import { memoLabels, prepareOther, signOther } from '../crypto/others/transfer'
import { isOld, pendingSubmission, submit, Unconfirmed } from '../crypto/submission'
import { noteUse } from '../networkUse'
import { prepareTransfer, recipientError, signTransfer } from '../crypto/transfer'
import { usePaymentOperation } from '../usePaymentOperation'
import { useSendFee } from '../useSendFee'

const SENT_FOR = 1200

function firstNetwork(symbol, networks, balances) {
    const options = networksOf(symbol, networks)
    return options.find(({ chainId }) => (amountOn(balances, chainId, symbol) ?? 0n) > 0n) ?? options[0]
}

function SendPage({ symbol, wallet, wallets, networks, symbols, keyring, balances, prices, internal, draft, onChooseCoin, onRefresh, onBack, onDone, onHistory, onSwapForFee }) {
    const [chosenId, setChosenId] = useState(draft?.chosenId ?? null)
    const [recipient, setRecipient] = useState(draft?.recipient ?? '')
    const [memo, setMemo] = useState(draft?.memo ?? '')
    const [amountText, setAmountText] = useState(draft?.amountText ?? '')
    const [all, setAll] = useState(draft?.all ?? false)
    const [feeMode, setFeeMode] = useState(draft?.feeMode ?? null)
    const [password, setPassword] = useState('')
    const [prepared, setPrepared] = useState(null)
    const [busy, setBusy] = useState('')
    const [popup, setPopup] = useState('')
    const [error, setError] = useState('')
    const [attempt, setAttempt] = useState(() => pendingSubmission(wallet.id))
    const operation = usePaymentOperation()
    const title = internal ? 'Transfer to my wallet' : 'Send'

    const options = symbol ? networksOf(symbol, networks) : []
    const network = !symbol ? null : chosenId === null ? firstNetwork(symbol, networks, balances) : options.find(({ chainId }) => chainId === chosenId) ?? null
    const chainId = network?.chainId
    const native = network?.native
    const decimals = network ? coinOf(chainId, symbol).decimals : 0
    const coins = network ? balances?.[chainId]?.coins ?? null : null
    const balanceReady = Boolean(coins && coins[symbol] !== undefined && coins[native] !== undefined && !balances[chainId].failed)
    const evm = network?.kind === 'evm'
    const amount = all ? coins?.[symbol] : network ? parseAmount(amountText, decimals) : null

    const problem = (value) => {
        if (!recipient.trim()) return internal ? 'Choose a wallet' : 'Enter an address'
        const wrong = evm ? recipientError(recipient.trim(), wallet, chainId) : ''
        if (wrong) return wrong
        if (!balanceReady) return 'Could not load the current balance. Refresh this wallet and try again.'
        if (!value) return 'Enter an amount'
        return value > (coins[symbol] ?? 0n) ? `Not enough ${labelOf(symbol)} on ${network.name}` : ''
    }

    const order = network ? { wallet, network, symbol, coins, recipient: recipient.trim(), amount, all, memo: memo.trim() } : null
    const fee = useSendFee(order, Boolean(network) && !prepared && !attempt && !busy && problem(amount) === '')
    const mode = feeMode ?? (fee.gasless?.prepared ? 'usdt' : 'native')

    if (attempt) {
        return <UnconfirmedStep attempt={attempt} title={title} onBack={onBack} onHistory={onHistory} onRestart={() => { setAttempt(null); setPrepared(null); setPassword(''); setError('') }} />
    }

    const confirm = (event) => {
        event.preventDefault()
        if (!password || !prepared) return
        void operation.run(async () => {
            const pending = pendingSubmission(wallet.id)
            if (pending) { setAttempt(pending); return }
            setBusy('Checking wallet password…')
            setError('')
            try {
                const phrase = await unlockPhrase(wallet, keyring, password)
                operation.ensureActive()
                if (isOld(prepared)) {
                    setPrepared(null)
                    setError('This check is too old. Press Continue to get the current fee.')
                    return
                }
                setBusy('Signing transaction…')
                setPopup('Signing…')
                const signed = await (prepared.other ? signOther : prepared.gasless ? signGasless : signTransfer)(prepared, phrase)
                operation.ensureActive()
                if (isOld(prepared)) {
                    setPopup('')
                    setPrepared(null)
                    setError('The network quote expired while signing. Review the current fee before sending.')
                    return
                }
                setBusy('Submitting transaction…')
                setPopup('Sending…')
                await submit({ walletId: wallet.id, hash: signed.hash ?? signed.op, ensureActive: operation.ensureActive, send: () => (prepared.gasless ? sendGasless : sendTransfer)(wallet.id, signed) })
                if (!operation.isActive()) return
                noteUse(wallet.id, [prepared.network.chainId], 3)
                onRefresh(wallet.id)
                setPopup('Sent')
                setTimeout(() => { if (operation.isActive()) onDone() }, SENT_FOR)
            } catch (err) {
                setPopup('')
                if (err instanceof Unconfirmed) setAttempt(err.attempt)
                else setError(err.message)
                if (['fee_changed', 'transfer_stale', 'transfer_rejected'].includes(err.code)) setPrepared(null)
            } finally {
                setPassword('')
                setBusy('')
            }
        })
    }

    const editAgain = () => {
        setPrepared(null)
        setPassword('')
        setError('')
    }

    if (prepared) {
        const target = wallets.find((item) => sameAddress(addressOn(item, prepared.network), prepared.recipient, prepared.network))
        const sent = popup === 'Sent'
        return (
            <div className={styles.page}>
                {popup && <SendingPopup step={popup} done={sent} />}
                <ScreenHeader title="Check and send" onBack={editAgain} busy={Boolean(busy) || sent} />
                <form className={styles.form} onSubmit={confirm}>
                    <div className={styles.box}>
                        <span className={styles.coinTotal}>
                            <CoinLogo symbol={prepared.symbol} network={prepared.network} size={44} />
                            <span className={styles.total}>{fullAmount(prepared.amount, prepared.decimals)} {labelOf(prepared.symbol)}</span>
                        </span>
                        <FeeLines prepared={prepared} from={wallet.name} to={target ? target.name : 'Address'} />
                        <span className={styles.fullAddress}>{prepared.recipient}</span>
                    </div>
                    <p className={styles.hint}>Check the address and the network. A sent transfer cannot be taken back.</p>
                    <fieldset className={styles.paymentFields} disabled={Boolean(busy) || sent}>
                        <Input type="password" label="Wallet password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} />
                    </fieldset>
                    {error && <p className={styles.error}>{error}</p>}
                    <PaymentButton busy={sent ? 'Sent' : busy} disabled={!password}>Send now</PaymentButton>
                </form>
            </div>
        )
    }

    if (!symbol) {
        return (
            <div className={styles.page}>
                <ScreenHeader title={title} onBack={onBack} />
                <p className={styles.hint}>Choose the token</p>
                <CoinList symbols={symbols} networks={networks} balances={balances} prices={prices} onOpen={onChooseCoin} />
            </div>
        )
    }

    if (!network) return <div className={styles.page}><ScreenHeader title={title} onBack={onBack} /><p className={styles.hint}>No supported network is available for this token.</p></div>
    const others = wallets.filter((item) => item.id !== wallet.id && !item.deletedAt && addressOn(item, network))
    const memoLabel = memoLabels[network.kind]

    const chooseNetwork = (id) => {
        if (id === chainId) return
        setChosenId(id)
        setAmountText('')
        setMemo('')
        setRecipient('')
        setAll(false)
        setFeeMode(null)
        setError('')
    }

    const swapForFee = () => onSwapForFee(
        {
            chainId,
            symbol: native,
            from: symbol,
            gas: fee.native?.error?.fee ? {
                required: fee.native.error.required.toString(),
                at: fee.native.error.readyAt,
            } : null,
        },
        { chosenId: chainId, recipient, memo, amountText, all, feeMode },
    )

    const review = (event) => {
        event.preventDefault()
        void operation.run(async () => {
            const pending = pendingSubmission(wallet.id)
            if (pending) { setAttempt(pending); return }
            const found = problem(amount)
            setError(found)
            if (found) return
            setChosenId(chainId)
            const ready = fee.take(mode)
            if (ready) {
                setPrepared(ready)
                return
            }
            setBusy('Checking network fee…')
            try {
                if (mode === 'usdt') {
                    const gasless = await prepareGasless(order)
                    if (!gasless) throw new Error(`Paying the fee in USDT is not available right now. Choose ${native}.`)
                    setPrepared(gasless)
                    return
                }
                setPrepared(await (evm ? prepareTransfer : prepareOther)(order))
            } catch (err) {
                setError(err.message)
            } finally {
                setBusy('')
            }
        })
    }

    const hintOf = (item) => {
        const held = amountOn(balances, item.chainId, symbol)
        return held === null ? '–' : `${fullAmount(held, coinOf(item.chainId, symbol).decimals)} ${labelOf(symbol)}`
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title={`${internal ? 'Transfer' : 'Send'} ${labelOf(symbol)}`} onBack={onBack} busy={Boolean(busy)}>
                <CoinLogo symbol={symbol} network={network} size={34} />
            </ScreenHeader>
            <form className={styles.form} onSubmit={review}>
                <fieldset className={styles.paymentFields} disabled={Boolean(busy)}>
                    <span className={styles.fieldTitle}>Network</span>
                    <NetworkPicker networks={options} chosen={chainId} onChoose={chooseNetwork} hintOf={hintOf} />
                    {internal ? (
                        others.length === 0 ? <p className={styles.hint}>None of your other wallets have an address on this network.</p> : (
                            <div className={styles.targets} role="radiogroup" aria-label="To">
                                {others.map((item) => {
                                    const address = addressOn(item, network)
                                    return (
                                        <button key={item.id} type="button" role="radio" aria-checked={recipient === address} className={recipient === address ? `${styles.target} ${styles.targetActive}` : styles.target} onClick={() => { setChosenId(chainId); setRecipient(address) }}>
                                            <span>{item.name}</span>
                                            <small>{shortAddress(address)}</small>
                                        </button>
                                    )
                                })}
                            </div>
                        )
                    ) : <Input label={`To address on ${network.name}`} value={recipient} maxLength={100} onChange={(e) => { setChosenId(chainId); setRecipient(e.target.value); setMemo('') }} />}
                    {memoLabel && !internal && <Input label={memoLabel} value={memo} maxLength={100} onChange={(e) => { setChosenId(chainId); setMemo(e.target.value) }} />}
                    <div className={styles.amountRow}>
                        <Input label={`Amount in ${labelOf(symbol)}`} value={all && balanceReady ? fullAmount(coins[symbol], decimals) : amountText} maxLength={80} onChange={(e) => { setChosenId(chainId); setAll(false); setAmountText(e.target.value) }} />
                        <button type="button" className={styles.max} onClick={() => { setChosenId(chainId); setAll(true) }} disabled={!balanceReady}>Max</button>
                    </div>
                    <FeeSection network={network} fee={fee} mode={mode} onMode={setFeeMode} prices={prices} onSwap={swapForFee}
                        waiting={balanceReady ? 'Enter the address and amount to see the fee.' : 'Waiting for the current balance.'} />
                </fieldset>
                {error && <p className={styles.error}>{error}</p>}
                <PaymentButton busy={busy} disabled={!balanceReady || (internal && others.length === 0)}>Continue</PaymentButton>
            </form>
        </div>
    )
}

export default SendPage
