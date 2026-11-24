import { useEffect, useState } from 'react'
import { formatUnits } from 'viem'
import form from './WalletForm.module.css'
import styles from './SwapPage.module.css'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import CoinLogo from '../components/CoinLogo'
import NetworkPicker from '../components/NetworkPicker'
import ScreenHeader from '../components/ScreenHeader'
import SwapFees from '../components/SwapFees'
import SwapTabs from '../components/SwapTabs'
import UnconfirmedStep from '../components/UnconfirmedStep'
import { getSwapNetworks } from '../api/wallets'
import { parseAmount, shortAddress, shortAmount } from '../crypto/amounts'
import { bridgeCoin, costOf, leastArriving, previewBridge, quoteBridge, runBridge } from '../crypto/bridge'
import { unlockPhrase } from '../crypto/keys'
import { addressOn } from '../crypto/networks'
import { Unconfirmed } from '../crypto/submission'

const WAIT = 500
const REFRESH = 15000
const RETRY = 4000
const BIG_LOSS = 0.05

function timeText(seconds) {
    if (seconds < 60) return 'Under a minute'
    return `About ${Math.ceil(seconds / 60)} min`
}

function BridgePage({ wallet, networks, allNetworks, keyring, balances, tab, onTab, onNetworks, onRefresh, onBack, onDone }) {
    const [allowed, setAllowed] = useState(null)
    const [fromId, setFromId] = useState(null)
    const [toId, setToId] = useState(null)
    const [picking, setPicking] = useState('')
    const [text, setText] = useState('')
    const [data, setData] = useState({ key: '', quote: null, error: '' })
    const [fees, setFees] = useState(null)
    const [reading, setReading] = useState(false)
    const [attempt, setAttempt] = useState(null)
    const [password, setPassword] = useState('')
    const [step, setStep] = useState('')
    const [error, setError] = useState('')

    useEffect(() => {
        let active = true
        getSwapNetworks().then((reply) => active && setAllowed(reply.between)).catch((err) => active && setError(err.message))
        return () => {
            active = false
        }
    }, [])

    const sources = networks.filter((network) => allowed?.from.includes(network.chainId))
    const heldOn = (network) => balances?.[network.chainId]?.coins?.USDT ?? 0n
    const from = sources.find((network) => network.chainId === fromId) ?? sources.find((network) => heldOn(network) > 0n) ?? sources[0] ?? null
    const targets = allNetworks.filter((network) => allowed?.to.includes(network.chainId) && network.chainId !== from?.chainId)
    const to = targets.find((network) => network.chainId === toId) ?? targets[0] ?? null
    const coin = from ? bridgeCoin(from.chainId) : null
    const targetCoin = to ? bridgeCoin(to.chainId) : null
    const coins = from ? balances?.[from.chainId]?.coins ?? null : null
    const have = coins?.USDT ?? 0n
    const amount = coin ? parseAmount(text, coin.decimals) : null
    const own = to ? addressOn(wallet, to) : null
    const key = from && to && amount ? [from.chainId, to.chainId, amount].join('|') : ''
    const quote = data.key === key ? data.quote : null
    const walletId = wallet.id

    useEffect(() => {
        if (!key || step) return
        let active = true
        let timer = null
        const [source, target, units] = key.split('|')
        const run = async () => {
            let pause = REFRESH
            try {
                const next = await quoteBridge({ walletId, from: Number(source), to: Number(target), amount: BigInt(units) })
                if (active) setData({ key, quote: next, error: '' })
            } catch (err) {
                pause = RETRY
                if (active) setData((previous) => (previous.key === key && previous.quote ? previous : { key, quote: null, error: err.message }))
            }
            if (active) timer = setTimeout(run, pause)
        }
        timer = setTimeout(run, WAIT)
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [key, step, walletId])

    if (!from || !to) {
        return (
            <div className={form.page}>
                <ScreenHeader title="Swap" onBack={onBack} />
                <SwapTabs tab={tab} onChoose={onTab} />
                {error ? <p className={form.error}>{error}</p> : allowed ? <p className={form.hint}>Swaps work only on real networks. They are not available with test coins.</p> : <Spinner size={24} />}
            </div>
        )
    }

    if (picking) {
        const choose = (chainId) => {
            if (picking === 'from') {
                setFromId(chainId)
                if (chainId === to.chainId) setToId(from.chainId)
            } else {
                setToId(chainId)
            }
            setPicking('')
        }
        return (
            <div className={form.page}>
                <ScreenHeader title={picking === 'from' ? 'From network' : 'To network'} onBack={() => setPicking('')} />
                <NetworkPicker
                    networks={picking === 'from' ? sources : targets}
                    chosen={picking === 'from' ? from.chainId : to.chainId}
                    onChoose={choose}
                    hintOf={(network) => shortAmount(heldOn(network), bridgeCoin(network.chainId).decimals)}
                />
            </div>
        )
    }

    const cost = quote ? costOf(from.chainId, to.chainId, amount, quote.amountOut) : 0n
    const loss = quote ? Number(cost) / Number(amount) : 0
    const tooMuch = Boolean(amount) && amount > have
    const problem = !amount ? '' : tooMuch ? `Not enough USDT on ${from.name}` : data.key === key ? data.error : ''
    const warning = loss > BIG_LOSS && <p className={form.error}>The charge is {(loss * 100).toFixed(1)}% of this amount. A bigger amount costs the same or little more.</p>

    if (attempt) {
        return <UnconfirmedStep attempt={attempt} title="Swap" onBack={onBack} onHistory={onDone} onRestart={() => { setAttempt(null); setFees(null); setData({ key: '', quote: null, error: '' }) }} />
    }

    const review = async (e) => {
        e.preventDefault()
        if (!quote || !own || problem || reading) return
        setError('')
        setReading(true)
        try {
            setFees(await previewBridge({ wallet, from, to, coins, amount, quote }))
        } catch (err) {
            setError(err.message)
        } finally {
            setReading(false)
        }
    }

    const submit = async (e) => {
        e.preventDefault()
        if (step || !password || !quote) return
        setError('')
        setStep('Checking your password…')
        try {
            const phrase = await unlockPhrase(wallet, keyring, password)
            await runBridge({ wallet, from, to, coins, amount, shown: quote, fees, phrase, onStep: setStep })
            onRefresh(wallet.id)
            onDone()
        } catch (err) {
            if (err instanceof Unconfirmed) setAttempt(err.attempt)
            else setError(err.message)
            setStep('')
        } finally {
            setPassword('')
        }
    }

    if (fees && quote) {
        const rows = [
            ['You send', `${formatUnits(amount, coin.decimals)} USDT`],
            ['From', from.name],
            ['To', `${to.name} (${shortAddress(own)})`],
            ['You get about', `${shortAmount(quote.amountOut, targetCoin.decimals)} USDT`],
            ['You get at least', `${shortAmount(leastArriving(quote.amountOut), targetCoin.decimals)} USDT`],
            ['Swap charge', `${shortAmount(cost, coin.decimals)} USDT`],
            ['Time', timeText(quote.seconds)],
            ['Swap service', 'Across'],
            ['Civenth fee', 'Free'],
        ]
        return (
            <div className={form.page}>
                <ScreenHeader title="Check and swap" onBack={() => { if (!step) { setFees(null); setError('') } }} />
                <form className={form.form} onSubmit={submit}>
                    <dl className={styles.rows}>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}<SwapFees fees={fees} network={from} /></dl>
                    {fees.count > 0 && <p className={form.hint}>Two steps: first a permission for exactly this amount, then the swap. The network fee is paid in {from.native} for both.</p>}
                    {warning}
                    <p className={form.hint}>Across is an outside service. If it cannot deliver, your USDT comes back to this wallet on {from.name}, which can take a few hours. A swap cannot be taken back.</p>
                    <Input type="password" label="Wallet password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} />
                    {error && <p className={form.error}>{error}</p>}
                    <button className={form.primary} type="submit" disabled={Boolean(step) || !password}>{step || 'Swap now'}</button>
                </form>
            </div>
        )
    }

    return (
        <div className={form.page}>
            <ScreenHeader title="Swap" onBack={onBack} />
            <SwapTabs tab={tab} onChoose={onTab} />
            <form className={form.form} onSubmit={review}>
                <span className={form.fieldTitle}>From</span>
                <button type="button" className={styles.pick} onClick={() => setPicking('from')}>
                    <CoinLogo symbol="USDT" network={from} size={36} />
                    <span>USDT on {from.name}</span>
                    <small>{shortAmount(have, coin.decimals)}</small>
                </button>
                <div className={form.amountRow}>
                    <Input label="Amount in USDT" value={text} maxLength={48} onChange={(e) => setText(e.target.value)} />
                    <button type="button" className={form.max} disabled={have === 0n} onClick={() => setText(formatUnits(have, coin.decimals))}>Max</button>
                </div>
                <span className={form.fieldTitle}>To</span>
                <button type="button" className={styles.pick} onClick={() => setPicking('to')}>
                    <CoinLogo symbol="USDT" network={to} size={36} />
                    <span>USDT on {to.name}</span>
                    <small>{quote ? `+${shortAmount(quote.amountOut, targetCoin.decimals)}` : key && !problem ? '…' : ''}</small>
                </button>
                {quote && <p className={form.hint}>Charge {shortAmount(cost, coin.decimals)} USDT, plus the network fee in {from.native}. {timeText(quote.seconds)}.</p>}
                {warning}
                {problem && <p className={form.error}>{problem}</p>}
                {error && error !== problem && <p className={form.error}>{error}</p>}
                {!own && <p className={form.hint}>{to.name} is not turned on in this wallet yet.</p>}
                {own
                    ? <button className={form.primary} type="submit" disabled={!quote || Boolean(problem) || reading}>{reading ? <Spinner size={20} /> : 'Continue'}</button>
                    : <button className={form.primary} type="button" onClick={onNetworks}>Turn on {to.name}</button>}
            </form>
        </div>
    )
}

export default BridgePage
