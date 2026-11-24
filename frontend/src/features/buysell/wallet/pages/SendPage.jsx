import { useState } from 'react'
import styles from './WalletForm.module.css'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import CoinList from '../components/CoinList'
import CoinLogo from '../components/CoinLogo'
import FeeLines from '../components/FeeLines'
import NetworkPicker from '../components/NetworkPicker'
import ContactPicker from '../components/ContactPicker'
import ScreenHeader from '../components/ScreenHeader'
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
import { isOld, submit, Unconfirmed } from '../crypto/submission'
import { prepareTransfer, recipientError, signTransfer } from '../crypto/transfer'

function firstNetwork(symbol, networks, balances) {
    const options = networksOf(symbol, networks)
    return options.find(({ chainId }) => (amountOn(balances, chainId, symbol) ?? 0n) > 0n) ?? options[0]
}

function SendPage({ symbol, wallet, wallets, networks, symbols, keyring, balances, prices, internal, onChooseCoin, onRefresh, onBack, onDone, onHistory }) {
    const [chosenId, setChosenId] = useState(null)
    const [recipient, setRecipient] = useState('')
    const [memo, setMemo] = useState('')
    const [amountText, setAmountText] = useState('')
    const [all, setAll] = useState(false)
    const [password, setPassword] = useState('')
    const [prepared, setPrepared] = useState(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [attempt, setAttempt] = useState(null)
    const title = internal ? 'Transfer to my wallet' : 'Send'

    if (!symbol) {
        return (
            <div className={styles.page}>
                <ScreenHeader title={title} onBack={onBack} />
                <p className={styles.hint}>Choose the token</p>
                <CoinList symbols={symbols} networks={networks} balances={balances} prices={prices} onOpen={onChooseCoin} />
            </div>
        )
    }

    const options = networksOf(symbol, networks)
    const network = options.find(({ chainId }) => chainId === chosenId) ?? firstNetwork(symbol, networks, balances)
    if (!network) return <div className={styles.page}><ScreenHeader title={title} onBack={onBack} /><p className={styles.hint}>No supported network is available for this token.</p></div>
    const { chainId, native } = network
    const { decimals } = coinOf(chainId, symbol)
    const coins = balances?.[chainId]?.coins ?? null
    const balanceReady = Boolean(coins && coins[symbol] !== undefined && coins[native] !== undefined && !balances[chainId].failed)
    const evm = network.kind === 'evm'
    const others = wallets.filter((item) => item.id !== wallet.id && !item.deletedAt && addressOn(item, network))
    const memoLabel = memoLabels[network.kind]
    const canGasless = (chainId === 56 || chainId === 97) && symbol === 'USDT'

    const chooseNetwork = (id) => {
        setChosenId(id)
        setAmountText('')
        setMemo('')
        if (internal) setRecipient('')
        setAll(false)
        setError('')
    }

    const problem = (amount) => {
        if (!recipient.trim()) return internal ? 'Choose a wallet' : 'Enter an address'
        const wrong = evm ? recipientError(recipient.trim(), wallet, chainId) : ''
        if (wrong) return wrong
        if (!balanceReady) return 'Could not load the current balance. Refresh this wallet and try again.'
        if (!amount) return 'Enter an amount'
        return amount > (coins[symbol] ?? 0n) ? `Not enough ${labelOf(symbol)} on ${network.name}` : ''
    }

    const review = async (e) => {
        e.preventDefault()
        if (busy) return
        const amount = all ? coins?.[symbol] : parseAmount(amountText, decimals)
        const found = problem(amount)
        setError(found)
        if (found) return
        setBusy(true)
        try {
            const order = { wallet, network, symbol, coins, recipient: recipient.trim(), amount, all, memo: memo.trim() }
            if (!evm) {
                setPrepared(await prepareOther(order))
                return
            }
            const gasless = canGasless ? await prepareGasless(order) : null
            if (canGasless && !gasless && !coins[native]) throw new Error('USDT transfers are paused right now. Try again later.')
            setPrepared(gasless ?? await prepareTransfer(order))
        } catch (err) {
            setError(err.message)
        } finally {
            setBusy(false)
        }
    }

    const confirm = async (e) => {
        e.preventDefault()
        if (busy || !password || !prepared) return
        setBusy(true)
        setError('')
        try {
            const phrase = await unlockPhrase(wallet, keyring, password)
            if (isOld(prepared)) {
                setPassword('')
                setBusy(false)
                setPrepared(null)
                setError('This check is too old. Press Continue to get the current fee.')
                return
            }
            const signed = await (prepared.other ? signOther : prepared.gasless ? signGasless : signTransfer)(prepared, phrase)
            await submit({ walletId: wallet.id, hash: signed.hash ?? signed.op, send: () => (prepared.gasless ? sendGasless : sendTransfer)(wallet.id, signed) })
            onRefresh(wallet.id)
            onDone()
        } catch (err) {
            setPassword('')
            if (err instanceof Unconfirmed) setAttempt(err.attempt)
            else setError(err.message)
            setBusy(false)
            if (['fee_changed', 'transfer_stale', 'transfer_rejected'].includes(err.code)) setPrepared(null)
        }
    }

    const editAgain = () => {
        setPrepared(null)
        setPassword('')
        setError('')
    }

    if (attempt) {
        return <UnconfirmedStep attempt={attempt} title={title} onBack={onBack} onHistory={onHistory} onRestart={() => { setAttempt(null); editAgain() }} />
    }

    if (prepared) {
        const target = wallets.find((item) => sameAddress(addressOn(item, prepared.network), prepared.recipient, prepared.network))
        return (
            <div className={styles.page}>
                <ScreenHeader title="Check and send" onBack={editAgain} />
                <form className={styles.form} onSubmit={confirm}>
                    <div className={styles.box}>
                        <span className={styles.coinTotal}>
                            <CoinLogo symbol={symbol} network={prepared.network} size={44} />
                            <span className={styles.total}>{fullAmount(prepared.amount, prepared.decimals)} {labelOf(symbol)}</span>
                        </span>
                        <FeeLines prepared={prepared} from={wallet.name} to={target ? target.name : 'Address'} />
                        <span className={styles.fullAddress}>{prepared.recipient}</span>
                    </div>
                    <p className={styles.hint}>Check the address and the network. A sent transfer cannot be taken back.</p>
                    <Input type="password" label="Wallet password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} />
                    {error && <p className={styles.error}>{error}</p>}
                    <button className={styles.primary} type="submit" disabled={busy || !password}>{busy ? <Spinner size={20} /> : 'Send now'}</button>
                </form>
            </div>
        )
    }

    const hintOf = (item) => {
        const amount = amountOn(balances, item.chainId, symbol)
        return amount === null ? '–' : `${fullAmount(amount, coinOf(item.chainId, symbol).decimals)} ${labelOf(symbol)}`
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title={`${internal ? 'Transfer' : 'Send'} ${labelOf(symbol)}`} onBack={onBack}>
                <CoinLogo symbol={symbol} network={network} size={34} />
            </ScreenHeader>
            <form className={styles.form} onSubmit={review}>
                <span className={styles.fieldTitle}>Network</span>
                <NetworkPicker networks={options} chosen={chainId} onChoose={chooseNetwork} hintOf={hintOf} />
                {internal ? (
                    others.length === 0 ? <p className={styles.hint}>You need another wallet with this network turned on to move coins to it.</p> : (
                        <div className={styles.targets} role="radiogroup" aria-label="To">
                            {others.map((item) => {
                                const address = addressOn(item, network)
                                return (
                                    <button key={item.id} type="button" role="radio" aria-checked={recipient === address} className={recipient === address ? `${styles.target} ${styles.targetActive}` : styles.target} onClick={() => setRecipient(address)}>
                                        <span>{item.name}</span>
                                        <small>{shortAddress(address)}</small>
                                    </button>
                                )
                            })}
                        </div>
                    )
                ) : <Input label={`To address on ${network.name}`} value={recipient} maxLength={100} onChange={(e) => setRecipient(e.target.value)} />}
                {!internal && <ContactPicker network={network} address={recipient.trim()} memo={memo.trim()} onChoose={(contact) => { setRecipient(contact.address); setMemo(contact.memo) }} />}
                {memoLabel && !internal && <Input label={memoLabel} value={memo} maxLength={100} onChange={(e) => setMemo(e.target.value)} />}
                <div className={styles.amountRow}>
                    <Input label={`Amount in ${labelOf(symbol)}`} value={all && balanceReady ? fullAmount(coins[symbol], decimals) : amountText} maxLength={80} onChange={(e) => { setAll(false); setAmountText(e.target.value) }} />
                    <button type="button" className={styles.max} onClick={() => { setChosenId(chainId); setAll(true) }} disabled={!balanceReady}>Max</button>
                </div>
                <p className={styles.hint}>{canGasless ? `The fee is taken in USDT. You do not need ${native}.` : `The network fee is paid in ${native} from this wallet on ${network.name}.`}</p>
                {error && <p className={styles.error}>{error}</p>}
                {!balanceReady && <p className={styles.hint}>Waiting for the current token and network-fee balance.</p>}
                <button className={styles.primary} type="submit" disabled={busy || !balanceReady || (internal && others.length === 0)}>{busy ? <Spinner size={20} /> : 'Continue'}</button>
            </form>
        </div>
    )
}

export default SendPage
