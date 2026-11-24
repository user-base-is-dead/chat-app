import { useEffect, useState } from 'react'
import form from './WalletForm.module.css'
import styles from './TokensPage.module.css'
import Input from '../../../../components/Input/Input'
import CoinLogo from '../components/CoinLogo'
import NetworkPicker from '../components/NetworkPicker'
import ScreenHeader from '../components/ScreenHeader'
import { addToken, removeToken, searchTokens } from '../api/wallets'
import { shortAddress } from '../crypto/amounts'
import { coinName, labelOf, networksOf } from '../crypto/coins'
import { listedHeld } from '../crypto/holdings'

const WAIT = 350

function TokensPage({ wallet, networks, symbols, balances, marks, onMark, onRefresh, onBack }) {
    const [query, setQuery] = useState('')
    const [data, setData] = useState({ text: '', tokens: [] })
    const [busy, setBusy] = useState('')
    const [error, setError] = useState('')
    const [custom, setCustom] = useState(false)
    const [chainId, setChainId] = useState(networks[0].chainId)
    const [contract, setContract] = useState('')
    const text = query.trim()
    const mine = new Set(listedHeld(balances))

    useEffect(() => {
        if (text.length < 2) return
        let active = true
        const timer = setTimeout(() => {
            searchTokens(text).then((tokens) => active && setData({ text, tokens })).catch((err) => active && setError(err.message))
        }, WAIT)
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [text])

    const run = async (key, action) => {
        if (busy) return false
        setBusy(key)
        setError('')
        try {
            await action()
            await onRefresh(wallet.id)
            return true
        } catch (err) {
            setError(err.message)
            return false
        } finally {
            setBusy('')
        }
    }

    const toggle = (token) => run(token.id, () => (mine.has(token.id)
        ? removeToken(wallet.id, token.chainId, token.contract)
        : addToken(wallet.id, token.chainId, token.contract)))

    const submit = async (e) => {
        e.preventDefault()
        if (await run('custom', () => addToken(wallet.id, chainId, contract.trim()))) setContract('')
    }

    const networkOf = (id) => networks.find((network) => network.chainId === id)
    const found = data.text === text && text.length > 1 ? data.tokens.filter((token) => networkOf(token.chainId)) : []
    const coins = symbols.filter((symbol) => !mine.has(symbol) && (!text || labelOf(symbol).toLowerCase().includes(text.toLowerCase()) || coinName(symbol).toLowerCase().includes(text.toLowerCase())))

    return (
        <div className={form.page}>
            <ScreenHeader title="Manage tokens" onBack={onBack} />
            <input className={styles.search} type="text" value={query} maxLength={64} placeholder="Name, symbol or contract address" aria-label="Search tokens" onChange={(e) => setQuery(e.target.value)} />
            {error && <p className={form.error}>{error}</p>}
            {found.length > 0 && (
                <section className={styles.list}>
                    {found.map((token) => (
                        <div key={token.id} className={styles.row}>
                            <CoinLogo symbol={token.id} network={networkOf(token.chainId)} size={38} />
                            <span className={styles.text}>
                                <span className={styles.name}>{token.symbol} <small>{token.name}</small></span>
                                <span className={styles.hint}>{networkOf(token.chainId).name} · {shortAddress(token.contract)}</span>
                            </span>
                            <button type="button" className={styles.button} disabled={busy === token.id} onClick={() => toggle(token)}>{mine.has(token.id) ? 'Remove' : 'Add'}</button>
                        </div>
                    ))}
                </section>
            )}
            {text.length > 1 && data.text === text && found.length === 0 && coins.length === 0 && <p className={form.hint}>No token found in the list</p>}
            {text.length < 2 && mine.size > 0 && (
                <section className={styles.list}>
                    {[...mine].map((id) => (
                        <div key={id} className={styles.row}>
                            <CoinLogo symbol={id} network={networksOf(id, networks)[0]} size={38} />
                            <span className={styles.text}>
                                <span className={styles.name}>{labelOf(id)} <small>{coinName(id)}</small></span>
                                <span className={styles.hint}>{networksOf(id, networks)[0]?.name}</span>
                            </span>
                            <button type="button" className={styles.button} onClick={() => onMark(id, marks[id] === 'hidden' ? '' : 'hidden')}>{marks[id] === 'hidden' ? 'Show' : 'Hide'}</button>
                        </div>
                    ))}
                </section>
            )}
            <section className={styles.list}>
                {coins.slice(0, 80).map((symbol) => (
                    <div key={symbol} className={styles.row}>
                        <CoinLogo symbol={symbol} size={38} />
                        <span className={styles.text}>
                            <span className={styles.name}>{symbol} <small>{coinName(symbol)}</small></span>
                            <span className={styles.hint}>{networksOf(symbol, networks).length} networks</span>
                        </span>
                        <button type="button" className={styles.button} onClick={() => onMark(symbol, marks[symbol] === 'hidden' ? '' : 'hidden')}>{marks[symbol] === 'hidden' ? 'Show' : 'Hide'}</button>
                    </div>
                ))}
            </section>
            {custom ? (
                <form className={form.form} onSubmit={submit}>
                    <p className={form.hint}>Add a token that is not in the list. It is shown as Unverified and not counted in your balance.</p>
                    <NetworkPicker networks={networks.filter((network) => network.kind === 'evm')} chosen={chainId} onChoose={setChainId} />
                    <Input label="Token contract address" value={contract} maxLength={64} onChange={(e) => setContract(e.target.value)} />
                    <button className={form.primary} type="submit" disabled={Boolean(busy) || !contract.trim()}>Add token</button>
                </form>
            ) : <button type="button" className={styles.button} onClick={() => setCustom(true)}>Add by contract address</button>}
        </div>
    )
}

export default TokensPage
