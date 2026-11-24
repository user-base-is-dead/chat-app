import { useEffect, useState } from 'react'
import form from './WalletForm.module.css'
import styles from './SwapPage.module.css'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import CoinLogo from '../components/CoinLogo'
import NetworkPicker from '../components/NetworkPicker'
import SwapFees from '../components/SwapFees'
import SwapTabs from '../components/SwapTabs'
import UnconfirmedStep from '../components/UnconfirmedStep'
import ScreenHeader from '../components/ScreenHeader'
import { getSwapNetworks } from '../api/wallets'
import { dollars, fullAmount, parseAmount, shortAmount } from '../crypto/amounts'
import { coinOf, labelOf, symbolsOn } from '../crypto/coins'
import { listedHeld } from '../crypto/holdings'
import { unlockPhrase } from '../crypto/keys'
import { Unconfirmed } from '../crypto/submission'
import { previewSwap, quoteSwap, runSwap, surelyOut } from '../crypto/swap'

const WAIT = 500
const REFRESH = 15000
const slippages = [50, 100, 300]
const BIG_LOSS = 0.05

function SwapPage({ wallet, networks, keyring, balances, tab, onTab, onRefresh, onBack, onDone }) {
    const [allowed, setAllowed] = useState(null)
    const [chainId, setChainId] = useState(null)
    const [picking, setPicking] = useState('')
    const [from, setFrom] = useState('')
    const [to, setTo] = useState('')
    const [text, setText] = useState('')
    const [slippage, setSlippage] = useState(100)
    const [data, setData] = useState({ key: '', quote: null, error: '' })
    const [fees, setFees] = useState(null)
    const [reading, setReading] = useState(false)
    const [attempt, setAttempt] = useState(null)
    const [password, setPassword] = useState('')
    const [step, setStep] = useState('')
    const [error, setError] = useState('')

    useEffect(() => {
        let active = true
        getSwapNetworks().then((reply) => active && setAllowed(reply.networks)).catch((err) => active && setError(err.message))
        return () => {
            active = false
        }
    }, [])

    const usable = networks.filter((network) => allowed?.includes(network.chainId))
    const network = usable.find((item) => item.chainId === chainId) ?? usable.find((item) => Object.values(balances?.[item.chainId]?.coins ?? {}).some((amount) => amount > 0n)) ?? usable[0] ?? null
    const coins = network ? balances?.[network.chainId]?.coins ?? null : null
    const known = network ? balances?.[network.chainId] : null
    const choices = network ? [...symbolsOn([network]), ...(known ? listedHeld({ known }) : [])] : []
    const source = choices.includes(from) ? from : choices.find((symbol) => (coins?.[symbol] ?? 0n) > 0n) ?? network?.native ?? ''
    const target = choices.includes(to) && to !== source ? to : choices.find((symbol) => symbol !== source && (symbol === 'USDT' || symbol === 'USDC')) ?? choices.find((symbol) => symbol !== source) ?? ''
    const coin = network && source ? coinOf(network.chainId, source) : null
    const targetCoin = network && target ? coinOf(network.chainId, target) : null
    const amount = coin ? parseAmount(text, coin.decimals) : null
    const have = coins?.[source] ?? 0n
    const key = network && amount ? [network.chainId, source, target, amount].join('|') : ''
    const quote = data.key === key ? data.quote : null
    const walletId = wallet.id

    useEffect(() => {
        if (!key || step) return
        let active = true
        let timer = null
        const [chain, pay, get, units] = key.split('|')
        const order = { wallet: { id: walletId }, network: { chainId: Number(chain) }, from: pay, to: get, amount: BigInt(units) }
        const run = async () => {
            try {
                const next = await quoteSwap(order)
                if (active) setData({ key, quote: next, error: '' })
            } catch (err) {
                if (active) setData((previous) => (previous.key === key && previous.quote ? previous : { key, quote: null, error: err.message }))
            }
            if (active) timer = setTimeout(run, REFRESH)
        }
        timer = setTimeout(run, WAIT)
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [key, step, walletId])

    if (!allowed) return <div className={form.page}><ScreenHeader title="Swap" onBack={onBack} />{error ? <p className={form.error}>{error}</p> : <Spinner size={24} />}</div>
    if (!network) return <div className={form.page}><ScreenHeader title="Swap" onBack={onBack} /><p className={form.hint}>Swaps work only on real networks. They are not available with test coins.</p></div>

    const choose = (symbol) => {
        if (picking === 'from') {
            setFrom(symbol)
            if (symbol === target) setTo(source)
        } else {
            setTo(symbol)
            if (symbol === source) setFrom(target)
        }
        setPicking('')
        setText('')
    }

    if (picking) {
        return (
            <div className={form.page}>
                <ScreenHeader title={picking === 'from' ? 'You pay' : 'You get'} onBack={() => setPicking('')} />
                <div className={styles.choices}>
                    {choices.map((symbol) => (
                        <button key={symbol} type="button" className={styles.choice} onClick={() => choose(symbol)}>
                            <CoinLogo symbol={symbol} network={network} size={36} />
                            <span>{labelOf(symbol)}</span>
                            <small>{shortAmount(coins?.[symbol] ?? 0n, coinOf(network.chainId, symbol).decimals)}</small>
                        </button>
                    ))}
                </div>
                <p className={form.hint}>To swap into another token, add it first in Manage tokens.</p>
            </div>
        )
    }

    const loss = quote && quote.usdIn > 0 ? 1 - quote.usdOut / quote.usdIn : 0
    const problem = !amount ? '' : amount > have ? `Not enough ${labelOf(source)} on ${network.name}` : data.key === key ? data.error : ''

    if (attempt) {
        return <UnconfirmedStep attempt={attempt} title="Swap" onBack={onBack} onHistory={onDone} onRestart={() => { setAttempt(null); setFees(null); setData({ key: '', quote: null, error: '' }) }} />
    }

    const review = async (e) => {
        e.preventDefault()
        if (!quote || problem || reading) return
        setError('')
        setReading(true)
        try {
            setFees(await previewSwap({ wallet, network, coins, from: source, to: target, amount, quote, slippage }))
        } catch (err) {
            setError(err.message)
        } finally {
            setReading(false)
        }
    }

    const submit = async (e) => {
        e.preventDefault()
        if (step || !password) return
        setError('')
        setStep('Checking your password…')
        try {
            const phrase = await unlockPhrase(wallet, keyring, password)
            await runSwap({ wallet, network, coins, from: source, to: target, amount, quote, slippage, fees, phrase, onStep: setStep })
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
            ['You pay', `${fullAmount(amount, coin.decimals)} ${labelOf(source)}`],
            ['You get about', `${shortAmount(quote.amountOut, targetCoin.decimals)} ${labelOf(target)}`],
            ['You get at least', `${shortAmount(surelyOut(quote.amountOut, slippage), targetCoin.decimals)} ${labelOf(target)}`],
            ['Allowed price change', `${slippage / 100}%`],
            ['Network', network.name],
            ['Swap service', 'KyberSwap'],
            ['Civenth fee', 'Free'],
        ]
        return (
            <div className={form.page}>
                <ScreenHeader title="Check and swap" onBack={() => { if (!step) { setFees(null); setError('') } }} />
                <form className={form.form} onSubmit={submit}>
                    <dl className={styles.rows}>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}<SwapFees fees={fees} network={network} /></dl>
                    {fees.count > 0 && <p className={form.hint}>Two steps: first a permission for exactly this amount, then the swap. The network fee is paid in {network.native} for both.</p>}
                    {loss > BIG_LOSS && <p className={form.error}>You lose about {(loss * 100).toFixed(1)}% of the value in this swap.</p>}
                    <p className={form.hint}>A swap cannot be taken back.</p>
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
                <span className={form.fieldTitle}>You pay</span>
                <button type="button" className={styles.pick} onClick={() => setPicking('from')}>
                    <CoinLogo symbol={source} network={network} size={36} />
                    <span>{labelOf(source)}</span>
                    <small>{fullAmount(have, coin.decimals)}</small>
                </button>
                <div className={form.amountRow}>
                    <Input label={`Amount in ${labelOf(source)}`} value={text} maxLength={48} onChange={(e) => setText(e.target.value)} />
                    <button type="button" className={form.max} disabled={!coin.contract || have === 0n} onClick={() => setText(fullAmount(have, coin.decimals))}>Max</button>
                </div>
                <span className={form.fieldTitle}>You get</span>
                <button type="button" className={styles.pick} onClick={() => setPicking('to')}>
                    <CoinLogo symbol={target} network={network} size={36} />
                    <span>{labelOf(target)}</span>
                    <small>{quote ? `${shortAmount(quote.amountOut, targetCoin.decimals)} (${dollars(quote.usdOut)})` : key && !problem ? '…' : ''}</small>
                </button>
                {loss > BIG_LOSS && <p className={form.error}>You lose about {(loss * 100).toFixed(1)}% of the value in this swap.</p>}
                <span className={form.fieldTitle}>Allowed price change</span>
                <div className={styles.slippages} role="radiogroup" aria-label="Allowed price change">
                    {slippages.map((value) => <button key={value} type="button" role="radio" aria-checked={slippage === value} className={slippage === value ? `${styles.slip} ${styles.slipActive}` : styles.slip} onClick={() => setSlippage(value)}>{value / 100}%</button>)}
                </div>
                <span className={form.fieldTitle}>Network</span>
                <NetworkPicker networks={usable} chosen={network.chainId} onChoose={(id) => { setChainId(id); setText('') }} />
                {(problem || error) && <p className={form.error}>{problem || error}</p>}
                <button className={form.primary} type="submit" disabled={!quote || Boolean(problem) || reading}>{reading ? <Spinner size={20} /> : 'Continue'}</button>
            </form>
        </div>
    )
}

export default SwapPage
