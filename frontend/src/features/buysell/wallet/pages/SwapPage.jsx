import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import form from './WalletForm.module.css'
import styles from './SwapPage.module.css'
import ChevronIcon from '../../../../components/Icons/ChevronIcon'
import InfoIcon from '../../../../components/Icons/InfoIcon'
import SettingsIcon from '../../../../components/Icons/SettingsIcon'
import Input from '../../../../components/Input/Input'
import Spinner from '../../../../components/Spinner/Spinner'
import CoinLogo from '../components/CoinLogo'
import GasSwapSummary from '../components/GasSwapSummary'
import PaymentButton from '../components/PaymentButton'
import ScreenHeader from '../components/ScreenHeader'
import SwapFees from '../components/SwapFees'
import TokenPicker from '../components/TokenPicker'
import UnconfirmedStep from '../components/UnconfirmedStep'
import { HistoryIcon, WalletIcon } from '../components/WalletIcons'
import { getSwapNetworks, sendGaslessSwap } from '../api/wallets'
import { dollars, fullAmount, parseAmount, shortAmount, shortNumber, toNumber } from '../crypto/amounts'
import { coinOf, labelOf, symbolsOn } from '../crypto/coins'
import { amountOn, listedHeld } from '../crypto/holdings'
import { unlockPhrase } from '../crypto/keys'
import { checkGasCoverage } from '../crypto/gasSwap'
import { prepareGaslessSwap, signGaslessSwap, swapFeeInUsdt } from '../crypto/gaslessSwap'
import { addressOn } from '../crypto/networks'
import { canStart, enginesFor, previewRoute, quoteRoute, runRoute, services } from '../crypto/routes'
import { pendingSubmission, submit, Unconfirmed } from '../crypto/submission'
import { noteUse } from '../networkUse'
import { usePaymentOperation } from '../usePaymentOperation'
import { useGasSwap } from '../useGasSwap'
import { feeChoices } from '../useSendFee'

const WAIT = 800
const REFRESH = 20000
const SLOW_REFRESH = 90000
const OLD = 60000
const BIG_LOSS = 0.05
const WORST_LOSS = 0.25
const slippages = [50, 100, 300]
const marks = [0, 25, 50, 75, 100]
const first = ['USDT', 'BNB', 'ETH', 'TRX', 'POL', 'AVAX', 'USDC']

const endings = {
    across: (name) => `Across is an outside service. If it cannot deliver, your coins come back to this wallet on ${name}, which can take a few hours.`,
    lifi: (name) => `LI.FI and the bridge it uses are outside services. If they cannot deliver, your coins come back to this wallet on ${name}. It can take a while, and a fee may be kept.`,
    thor: (name) => `Your coins go to a THORChain vault. If the price moves past your limit, they come back to this wallet on ${name} minus the network fees.`,
    kyber: () => '',
}

function timeText(seconds) {
    return seconds < 60 ? 'Under a minute' : `About ${Math.ceil(seconds / 60)} min`
}

function optionsOf(networks, balances, prices) {
    const rank = (symbol) => (first.includes(symbol) ? first.indexOf(symbol) : first.length)
    return networks
        .flatMap((network) => {
            const known = balances?.[network.chainId]
            const symbols = [...symbolsOn([network]), ...(known?.coins ? listedHeld({ known }) : [])]
            return symbols.map((symbol) => {
                const { decimals } = coinOf(network.chainId, symbol)
                const amount = amountOn(balances, network.chainId, symbol)
                const price = prices[symbol]?.price
                return { network, symbol, decimals, amount, value: amount === null || !price ? null : toNumber(amount, decimals) * price }
            })
        })
        .sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || Number(b.amount > 0n) - Number(a.amount > 0n) || rank(a.symbol) - rank(b.symbol))
}

function TokenButton({ option, onClick, disabled = false }) {
    return (
        <button type="button" className={styles.token} onClick={onClick} disabled={disabled}>
            <CoinLogo symbol={option.symbol} network={option.network} size={32} />
            <span className={styles.tokenText}>
                <span>{labelOf(option.symbol)}</span>
                <small>{option.network.name}</small>
            </span>
        </button>
    )
}

function SwapSettings({ slippage, onSlippage, onBack }) {
    return (
        <div className={form.page}>
            <ScreenHeader title="Swap settings" onBack={onBack} />
            <div className={form.form}>
                <span className={form.fieldTitle}>Allowed price change</span>
                <div className={styles.slippages} role="radiogroup" aria-label="Allowed price change">
                    {slippages.map((value) => <button key={value} type="button" role="radio" aria-checked={slippage === value} className={slippage === value ? `${styles.slip} ${styles.slipActive}` : styles.slip} onClick={() => onSlippage(value)}>{value / 100}%</button>)}
                </div>
                <p className={form.hint}>If the price moves more than this while your swap is running, the swap does not go through. This is not a charge. 1% is fine for most swaps.</p>
                <button className={form.primary} type="button" onClick={onBack}>Done</button>
            </div>
        </div>
    )
}

function SwapPage({ wallet, networks, allNetworks, keyring, balances, prices, preset, onSetup, onRefresh, onBack, onDone, onHistory }) {
    const [allowed, setAllowed] = useState(null)
    const [fromKey, setFromKey] = useState(preset ? { chainId: preset.chainId, symbol: preset.from !== preset.symbol ? preset.from : 'USDT' } : null)
    const [toKey, setToKey] = useState(preset ? { chainId: preset.chainId, symbol: preset.symbol } : null)
    const [picking, setPicking] = useState('')
    const [entered, setEntered] = useState(null)
    const [gasMode, setGasMode] = useState(Boolean(preset?.gas))
    const [slippage, setSlippage] = useState(100)
    const [settings, setSettings] = useState(false)
    const [data, setData] = useState({ key: '', quote: null, error: '' })
    const [reviewed, setReviewed] = useState(null)
    const [reading, setReading] = useState(false)
    const [kept, setKept] = useState(null)
    const [usdtFee, setUsdtFee] = useState({ key: '', fee: null })
    const [attempt, setAttempt] = useState(() => pendingSubmission(wallet.id))
    const [password, setPassword] = useState('')
    const [step, setStep] = useState('')
    const [error, setError] = useState('')
    const operation = usePaymentOperation()
    const latestBalances = useRef(balances)

    useLayoutEffect(() => { latestBalances.current = balances })

    const currentNative = (network) => {
        const known = latestBalances.current?.[network.chainId]
        if (known?.failed || typeof known?.coins?.[network.native] !== 'bigint') throw new Error('Refresh the wallet to check its current native balance before swapping for gas.')
        return known.coins[network.native]
    }

    useEffect(() => {
        let active = true
        getSwapNetworks().then((reply) => active && setAllowed(reply)).catch((err) => active && setError(err.message))
        return () => {
            active = false
        }
    }, [])

    const everywhere = allowed ? [...allowed.networks, ...Object.keys(allowed.routes.lifi ?? {}).map(Number), ...Object.keys(allowed.routes.thor ?? {}).map(Number)] : []
    const sources = allowed ? optionsOf(networks.filter((network) => canStart(allowed, network)), balances, prices) : []
    const all = allowed ? optionsOf(allNetworks.filter(({ chainId }) => everywhere.includes(chainId)), balances, prices) : []
    const matches = (key) => (option) => key && option.network.chainId === key.chainId && option.symbol === key.symbol
    const from = sources.find(matches(fromKey)) ?? sources[0] ?? null
    const targets = from ? all.filter((option) => enginesFor(allowed, from, option).length > 0) : []
    const to = targets.find(matches(toKey))
        ?? targets.find((option) => option.network === from.network && (from.symbol === 'USDT' ? option.symbol === from.network.native : option.symbol === 'USDT'))
        ?? targets[0] ?? null
    const coins = from ? balances?.[from.network.chainId]?.coins ?? null : null
    const have = from?.amount ?? 0n
    const native = from ? from.symbol === from.network.native : false
    const selectionChanged = Boolean((fromKey && (!from || !matches(fromKey)(from))) || (toKey && (!to || !matches(toKey)(to))))
    const gas = useGasSwap({ enabled: gasMode && entered === null && !selectionChanged, target: preset?.gas, wallet, from, to, coins, allowed, slippage })
    const text = entered ?? (gas.amount && from ? fullAmount(gas.amount, from.decimals) : '')
    const amount = from ? parseAmount(text, from.decimals) : null
    const own = to ? addressOn(wallet, to.network) : null
    const engines = from && to ? enginesFor(allowed, from, to) : []
    const key = from && to && amount && own && !selectionChanged ? [from.network.chainId, from.symbol, to.network.chainId, to.symbol, amount, slippage, engines.join('+')].join('|') : ''
    const quote = data.key === key ? data.quote : null
    const payInUsdt = Boolean(from && to && !gasMode && from.network.chainId === to.network.chainId && feeChoices(from.network, from.symbol) && engines.includes('kyber'))
    const feeKey = payInUsdt && coins?.[from.network.native] === 0n ? [wallet.id, from.network.chainId].join('|') : ''
    const usdtFeeNow = feeKey && usdtFee.key === feeKey ? usdtFee.fee : null
    const usdtMode = usdtFeeNow !== null
    const tooMuch = Boolean(amount) && amount + (usdtMode ? usdtFeeNow ?? 0n : 0n) > have

    useEffect(() => {
        if (!feeKey) return
        let active = true
        swapFeeInUsdt(wallet)
            .then((quote) => active && setUsdtFee({ key: feeKey, fee: quote?.networkFee ?? null }))
            .catch(() => active && setUsdtFee({ key: feeKey, fee: null }))
        return () => { active = false }
    }, [feeKey, wallet])

    useEffect(() => {
        if (!key || step || reading || reviewed || attempt) return
        let active = true
        let timer = null
        const [chain, pay, toChain, get, units, change, names] = key.split('|')
        const networkAt = (id) => allNetworks.find(({ chainId }) => chainId === Number(id))
        const order = { wallet, from: { network: networkAt(chain), symbol: pay }, to: { network: networkAt(toChain), symbol: get }, amount: BigInt(units), slippage: Number(change) }
        const run = async () => {
            let done = true
            if (document.visibilityState === 'visible') {
                try {
                    const next = await quoteRoute(order, names.split('+'))
                    if (active) setData({ key, quote: next, error: '' })
                } catch (err) {
                    done = false
                    if (active) setData((previous) => (previous.key === key && previous.quote ? previous : { key, quote: null, error: err.message }))
                }
            }
            if (active) timer = setTimeout(run, names.includes('lifi') && done ? SLOW_REFRESH : REFRESH)
        }
        timer = setTimeout(run, WAIT)
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [key, step, reading, reviewed, attempt, wallet, allNetworks])

    if (attempt) {
        return <UnconfirmedStep attempt={attempt} title="Swap" onBack={onBack} onHistory={onDone} onRestart={() => { setAttempt(null); setReviewed(null); setError(''); setData({ key: '', quote: null, error: '' }) }} />
    }
    if (!allowed) return <div className={form.page}><ScreenHeader title="Swap" onBack={onBack} />{error ? <p className={form.error}>{error}</p> : <Spinner size={24} />}</div>

    if (picking) {
        const choose = (next) => {
            const selected = picking === 'from' ? from : to
            if (selected && matches(next)(selected)) { setPicking(''); return }
            noteUse(wallet.id, [next.chainId], 1)
            if (picking === 'from') setFromKey(next)
            else setToKey(next)
            setPicking('')
            setGasMode(false)
            setEntered(picking === 'from' ? '' : text)
        }
        return <TokenPicker title={picking === 'from' ? 'You pay' : 'You get'} walletId={wallet.id} options={picking === 'from' ? sources : targets} chosen={picking === 'from' ? from : to} onChoose={choose} onBack={() => setPicking('')} />
    }

    if (settings) return <SwapSettings slippage={slippage} onSlippage={setSlippage} onBack={() => setSettings(false)} />

    if (reviewed) {
        const { from, to, amount, own, quote, fees, loss, gasless } = reviewed
        const confirm = (event) => {
            event.preventDefault()
            if (!password) return
            void operation.run(async () => {
                const pending = pendingSubmission(wallet.id)
                if (pending) { setAttempt(pending); return }
                setError('')
                setStep('Checking wallet password…')
                let started = false
                try {
                    const phrase = await unlockPhrase(reviewed.wallet, keyring, password)
                    operation.ensureActive()
                    started = true
                    if (Date.now() - quote.at > OLD) throw new Error('This quote expired. Review the latest quote before swapping.')
                    if (reviewed.gasTarget) checkGasCoverage({ target: reviewed.gasTarget, quote, fees, nativeHave: currentNative(from.network) })
                    if (reviewed.gasless) {
                        if (Date.now() - reviewed.gasless.readyAt > OLD) throw new Error('This fee expired. Review the swap again.')
                        setStep('Swapping…')
                        const signed = await signGaslessSwap(reviewed.gasless, phrase)
                        await submit({ walletId: wallet.id, hash: signed.op, type: 'swap', ensureActive: operation.ensureActive, send: () => sendGaslessSwap(wallet.id, signed) })
                    } else {
                        await runRoute({ ...reviewed, phrase, onStep: setStep, ensureActive: operation.ensureActive })
                    }
                    if (!operation.isActive()) return
                    noteUse(wallet.id, [from.network.chainId, to.network.chainId], 3)
                    onRefresh(wallet.id)
                    onDone()
                } catch (err) {
                    if (err instanceof Unconfirmed) setAttempt(err.attempt)
                    else setError(err.message)
                    if (started) {
                        setReviewed(null)
                        setData({ key: '', quote: null, error: '' })
                        if (operation.isActive()) onRefresh(wallet.id)
                    }
                } finally {
                    setStep('')
                    setPassword('')
                }
            })
        }
        const rows = [
            ['You pay', `${fullAmount(amount, from.decimals)} ${labelOf(from.symbol)}`],
            ['From', from.network.name],
            ['You get about', `${shortAmount(gasless ? BigInt(gasless.toAmount) : quote.amountOut, to.decimals)} ${labelOf(to.symbol)}`],
            ['You get at least', `${shortAmount(quote.least, to.decimals)} ${labelOf(to.symbol)}`],
            ['To network', to.network.name],
            ['Receiving address', own],
            ...(loss !== null ? [['Price difference', `${(loss * 100).toFixed(2)}%`]] : []),
            ['Time', timeText(quote.seconds)],
            ['Swap service', services[quote.engine]],
            ['Civenth fee', 'Free'],
            ...(gasless ? [['Network fee', `${shortAmount(gasless.fee, from.decimals)} USDT (paid in USDT)`], ['Total in USDT', `${fullAmount(amount + gasless.fee, from.decimals)} USDT`]] : []),
        ]
        return (
            <div className={form.page}>
                <ScreenHeader title="Check and swap" busy={Boolean(step)} onBack={() => { setReviewed(null); setPassword(''); setError('') }} />
                <form className={form.form} onSubmit={confirm}>
                    <dl className={styles.rows}>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}{fees && <SwapFees fees={fees} network={from.network} />}</dl>
                    {fees?.count > 0 && <p className={form.hint}>Two steps: first a permission for exactly this amount, then the swap. The network fee is paid in {from.network.native} for both.</p>}
                    {loss > BIG_LOSS && <p className={form.error}>You lose about {(loss * 100).toFixed(1)}% of the value in this swap.</p>}
                    <p className={form.hint}>{endings[quote.engine](from.network.name)} A swap cannot be taken back.</p>
                    <fieldset className={form.paymentFields} disabled={Boolean(step)}>
                        <Input type="password" label="Wallet password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} />
                    </fieldset>
                    {error && <p className={form.error}>{error}</p>}
                    <PaymentButton busy={step} disabled={!password}>Swap now</PaymentButton>
                </form>
            </div>
        )
    }

    if (!from || !to) return <div className={form.page}><ScreenHeader title="Swap" onBack={onBack} /><p className={form.hint}>Swaps work only on real networks. They are not available with test coins.</p></div>

    const priceIn = prices[from.symbol]?.price
    const priceOut = prices[to.symbol]?.price
    const valueIn = amount && priceIn ? toNumber(amount, from.decimals) * priceIn : null
    const valueOut = quote && priceOut ? toNumber(quote.amountOut, to.decimals) * priceOut : null
    const lossFor = next => valueIn && priceOut ? 1 - (toNumber(next.amountOut, to.decimals) * priceOut) / valueIn : null
    const loss = quote ? lossFor(quote) : null
    const lossMessage = value => `You would lose ${(value * 100).toFixed(0)}% of the value. Try a bigger amount or another coin.`
    const usdtShort = usdtMode && amount + usdtFeeNow > have && amount <= have
    const problem = selectionChanged ? 'Choose the networks and tokens again to get a quote.' : !amount ? ''
        : usdtShort ? `Not enough USDT. You need ${shortAmount(amount + usdtFeeNow, from.decimals)} USDT with the network fee` : tooMuch ? `Not enough ${labelOf(from.symbol)} on ${from.network.name}`
        : loss > WORST_LOSS ? lossMessage(loss) : data.key === key ? data.error : ''
    const nativeHave = coins?.[from.network.native] ?? 0n
    const upfrontShort = gasMode && amount === gas.amount && gas.fees?.total > nativeHave
    const noFee = Boolean(amount) && !tooMuch && !usdtMode && (nativeHave === 0n || (native && amount === have) || upfrontShort)
    const upfrontMessage = upfrontShort ? `Not enough ${from.network.native} for the swap’s upfront fee. Keep at least ${fullAmount(gas.fees.total, to.decimals)} ${from.network.native} before swapping.` : `Not enough ${from.network.native} to cover the network fee`
    const share = have > 0n && amount ? Math.min(100, gasMode ? Number(amount) / Number(have) * 100 : Number((amount * 100n) / have)) : 0
    const warning = loss > BIG_LOSS && loss <= WORST_LOSS && <p className={form.error}>You lose about {(loss * 100).toFixed(1)}% of the value in this swap. A bigger amount often costs less.</p>
    const back = sources.find(matches({ chainId: to.network.chainId, symbol: to.symbol }))
    const canFlip = Boolean(back) && enginesFor(allowed, back, from).length > 0

    const flip = () => {
        if (gasMode) return
        setFromKey({ chainId: to.network.chainId, symbol: to.symbol })
        setToKey({ chainId: from.network.chainId, symbol: from.symbol })
        setGasMode(false)
        setEntered('')
    }

    const changeAmount = value => {
        if (gasMode) return
        setFromKey({ chainId: from.network.chainId, symbol: from.symbol })
        setToKey({ chainId: to.network.chainId, symbol: to.symbol })
        setEntered(value)
    }

    const keepFee = () => {
        void operation.run(async () => {
            setError('')
            setReading(true)
            try {
                const short = `Not enough ${from.network.native} for the network fee`
                const probe = have / 2n
                if (probe <= 0n) throw new Error(short)
                const order = { wallet, from, to, coins, amount: probe, slippage, own }
                const probeQuote = await quoteRoute(order, engines)
                let total
                try {
                    total = (await previewRoute({ ...order, quote: probeQuote })).total
                } catch (err) {
                    if (err.code !== 'need_native' || typeof err.fee !== 'bigint') throw err
                    total = err.fees?.total ?? err.fee
                }
                const reserve = (total * 6n) / 5n
                if (reserve >= have) throw new Error(short)
                changeAmount(fullAmount(have - reserve, from.decimals))
                setKept(reserve)
            } catch (err) {
                setError(err.message)
            } finally {
                setReading(false)
            }
        })
    }

    const chooseShare = (part) => {
        if (part === 100 && native && own) { keepFee(); return }
        if (part === 100 && usdtMode) { changeAmount(have > usdtFeeNow ? fullAmount(have - usdtFeeNow, from.decimals) : ''); return }
        changeAmount(part === 0 ? '' : fullAmount((have * BigInt(part)) / 100n, from.decimals))
    }

    const review = (event) => {
        event.preventDefault()
        if (!quote || problem || noFee) return
        void operation.run(async () => {
            const pending = pendingSubmission(wallet.id)
            if (pending) { setAttempt(pending); return }
            setError('')
            setReading(true)
            try {
                const order = { wallet, from, to, coins, amount, slippage, own }
                const current = Date.now() - quote.at > OLD ? await quoteRoute(order, engines) : quote
                const currentLoss = lossFor(current)
                if (currentLoss > WORST_LOSS) throw new Error(lossMessage(currentLoss))
                const payGasless = async () => {
                    const gasless = await prepareGaslessSwap({ wallet, network: from.network, to, amount, have, quote: current, slippage })
                    setReviewed({ ...order, quote: current, fees: null, loss: currentLoss, gasTarget: null, gasless })
                }
                if (usdtMode) { await payGasless(); return }
                let fees
                try {
                    fees = await previewRoute({ ...order, quote: current })
                } catch (err) {
                    if (!payInUsdt || err.code !== 'need_native' || !(await swapFeeInUsdt(wallet))) throw err
                    await payGasless()
                    return
                }
                if (Date.now() - current.at > OLD) throw new Error('This quote expired while checking fees. Check the latest quote.')
                if (gasMode) checkGasCoverage({ target: preset.gas, quote: current, fees, nativeHave: currentNative(from.network) })
                setReviewed({ ...order, quote: current, fees, loss: currentLoss, gasTarget: gasMode ? preset.gas : null })
            } catch (err) {
                setError(err.message)
            } finally {
                setReading(false)
            }
        })
    }

    const waiting = Boolean(key && !quote && !problem)
    const rate = quote ? toNumber(quote.amountOut, to.decimals) / toNumber(amount, from.decimals) : null

    return (
        <div className={form.page}>
            <ScreenHeader title="Swap" onBack={onBack} busy={reading}>
                <span className={styles.tools}>
                    <button type="button" aria-label="Swap history" title="Swap history" onClick={onHistory} disabled={reading}><HistoryIcon /></button>
                    <button type="button" aria-label="Swap settings" title="Swap settings" onClick={() => setSettings(true)} disabled={reading || gasMode}><SettingsIcon /></button>
                </span>
            </ScreenHeader>
            <form className={form.form} onSubmit={review}>
                <fieldset className={form.paymentFields} disabled={reading}>
                    <div className={styles.pair}>
                        <section className={styles.side} aria-label="You pay">
                            <span className={styles.left}>
                                <input className={styles.amount} type="text" inputMode="decimal" value={text} maxLength={40} placeholder="0" aria-label={`Amount in ${labelOf(from.symbol)}`} readOnly={gasMode} onChange={(e) => changeAmount(e.target.value.replace(',', '.'))} />
                                <span className={styles.value}>{valueIn ? `≈ ${dollars(valueIn)}` : '$0.00'}</span>
                            </span>
                            <span className={styles.right}>
                                <TokenButton option={from} onClick={() => setPicking('from')} disabled={gasMode} />
                                <span className={styles.balance}><WalletIcon />{shortAmount(have, from.decimals)}</span>
                            </span>
                        </section>
                        <button type="button" className={styles.flip} aria-label="Switch the two coins" disabled={gasMode || !canFlip} onClick={flip}><ChevronIcon /></button>
                        <section className={styles.side} aria-label="You get" aria-busy={waiting}>
                            <span className={styles.left}>
                                <span className={quote ? styles.amount : `${styles.amount} ${styles.dim}`}>{quote ? shortAmount(quote.amountOut, to.decimals) : waiting ? <Spinner size={22} /> : '0'}</span>
                                <span className={styles.value}>{valueOut !== null ? dollars(valueOut) : '$0.00'}{valueIn && valueOut !== null ? ` (${loss > 0 ? '−' : '+'}${Math.abs(loss * 100).toFixed(2)}%)` : ''}</span>
                            </span>
                            <span className={styles.right}>
                                <TokenButton option={to} onClick={() => setPicking('to')} disabled={gasMode} />
                                <span className={styles.balance}><WalletIcon />{shortAmount(to.amount ?? 0n, to.decimals)}</span>
                            </span>
                        </section>
                    </div>
                    {gasMode && <GasSwapSummary gas={gas} network={to.network} decimals={to.decimals} source={{ symbol: labelOf(from.symbol), decimals: from.decimals }} slippage={slippage} edited={entered !== null} locked disabled={reading} onCalculate={() => { setEntered(null); gas.recalculate() }} />}
                    {(problem || noFee) && <p className={styles.notice}><InfoIcon />{problem || upfrontMessage}</p>}
                    {kept !== null && native && amount === have - kept && !problem && <p className={form.hint}>{shortAmount(kept, from.decimals)} {from.network.native} kept for the network fee</p>}
                    {!problem && !noFee && warning}
                    {error && <p className={form.error}>{error}</p>}
                    {quote && (
                        <dl className={styles.rows}>
                            <div><dt>Rate</dt><dd>1 {labelOf(from.symbol)} ≈ {shortNumber(rate)} {labelOf(to.symbol)}</dd></div>
                            <div><dt>Time</dt><dd>{timeText(quote.seconds)}</dd></div>
                            <div><dt>Swap service</dt><dd>{services[quote.engine]}</dd></div>
                            {usdtMode && <div><dt>Network fee</dt><dd>{shortAmount(usdtFeeNow, from.decimals)} USDT (paid in USDT)</dd></div>}
                        </dl>
                    )}
                    <div className={styles.slider} data-disabled={gasMode} style={{ '--share': `${share}%` }}>
                        {gasMode && amount && <span className={styles.shareValue}>{shortNumber(share)}% of balance</span>}
                        <input type="range" min="0" max="100" step={gasMode ? 'any' : '1'} value={share} disabled={gasMode || have === 0n} aria-label="Share of your balance" aria-valuetext={gasMode ? `${shortNumber(share)}% of balance` : undefined} onChange={(e) => {
                            chooseShare(Number(e.target.value))
                        }} />
                        <div className={styles.marks}>{marks.map((mark) => <button key={mark} type="button" disabled={gasMode || have === 0n} onClick={() => chooseShare(mark)}>{mark === 100 ? 'Max' : `${mark}%`}</button>)}</div>
                    </div>
                </fieldset>
                {!own && <p className={form.hint}>This wallet still needs an address for {to.network.name}.</p>}
                {own
                    ? <PaymentButton busy={reading ? 'Checking fees and route…' : gas.busy ? 'Calculating gas amount…' : waiting ? 'Finding a quote…' : ''} disabled={!quote || Boolean(problem) || noFee || gas.busy}>Swap</PaymentButton>
                    : <button className={form.primary} type="button" onClick={onSetup}>Complete wallet setup</button>}
            </form>
        </div>
    )
}

export default SwapPage
