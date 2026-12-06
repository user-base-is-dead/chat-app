import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import styles from './WalletPage.module.css'
import Spinner from '../../../../components/Spinner/Spinner'
import RetryButton from '../components/RetryButton'
import { deleteWallet, getWallets, restoreWallet, getWalletOrder, saveWalletOrder } from '../api/wallets'
import { dollarsOrDash } from '../crypto/amounts'
import { symbolsOn } from '../crypto/coins'
import { isPartial, listedHeld, totalDollars } from '../crypto/holdings'
import { enabledNetworks } from '../crypto/networks'
import { useBalances } from '../useBalances'
import { useMarks } from '../useMarks'
import { useLivePrices, useTokenPrices } from '../usePrices'
import { useWalletView } from '../useWalletView'
import AddWalletPage from './AddWalletPage'
import CoinPage from './CoinPage'
import CreateWalletPage from './CreateWalletPage'
import WalletSettingsPage from './WalletSettingsPage'
import EditWalletPage from './EditWalletPage'
import HistoryPage from './HistoryPage'
import WalletSetupPage from './WalletSetupPage'
import TokensPage from './TokensPage'
import SwapPage from './SwapPage'
import PhrasePage from './PhrasePage'
import ReceivePage from './ReceivePage'
import SendPage from './SendPage'
import WalletDetailPage from './WalletDetailPage'
import WalletAppearancePage from './WalletAppearancePage'
import WalletListPage from './WalletListPage'
import WalletPasswordPage from './WalletPasswordPage'

const addScreens = ['add', 'create', 'import']
const NONE = []
const LOAD_RETRY_DELAYS = [1000, 2000, 4000]
const WALLET_ORDER = 'civenth.walletOrder'

function readWalletOrder() {
    try {
        const saved = JSON.parse(localStorage.getItem(WALLET_ORDER))
        return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []
    } catch {
        return []
    }
}

const privateScreens = new Set(['create', 'import', 'send', 'transfer', 'swap', 'phrase', 'password', 'networks', 'walletSetup'])

function WalletContents() {
    const [data, setData] = useState(null)
    const [walletOrder, setWalletOrder] = useState(readWalletOrder)
    const [orderError, setOrderError] = useState('')
    const revision = useRef(0n)
    const orderWrites = useRef(Promise.resolve())
    const writingOrder = useRef(false)
    const pendingIds = useRef(null)
    const [error, setError] = useState('')
    const [nativeVisible, setNativeVisible] = useState(() => window.WalletHost?.visible?.() !== false)
    const { view: savedView, open, replace, root, back } = useWalletView()
    const alive = useRef(true)
    const pendingLoad = useRef(null)

    useEffect(() => {
        if (data || error) window.WalletHost?.ready?.()
    }, [data, error])

    useEffect(() => {
        const visibility = () => setNativeVisible(window.WalletHost?.visible?.() !== false)
        window.addEventListener('wallet-visibility', visibility)
        return () => window.removeEventListener('wallet-visibility', visibility)
    }, [])

    const load = useCallback(() => {
        if (pendingLoad.current) return pendingLoad.current

        const attempt = async () => {
            for (let index = 0; alive.current; index += 1) {
                try {
                    const next = await getWallets()
                    if (!alive.current) return
                    setData(next)
                    setError('')
                    return
                } catch (err) {
                    if (!alive.current) return
                    const wait = LOAD_RETRY_DELAYS[index]
                    if (!wait || (err.status !== 0 && err.status < 500)) {
                        setError(err.message)
                        return
                    }
                    await new Promise(resolve => setTimeout(resolve, wait))
                }
            }
        }

        const request = attempt().finally(() => { pendingLoad.current = null })
        pendingLoad.current = request
        return request
    }, [])

    useEffect(() => {
        alive.current = true
        load()
        return () => {
            alive.current = false
        }
    }, [load])

    const applyOrder = useCallback((response) => {
        const next = BigInt(response.revision)
        if (next < revision.current) return
        revision.current = next
        if (!writingOrder.current && !pendingIds.current) setWalletOrder(response.ids)
    }, [])

    const syncOrder = useCallback(async (wallets = []) => {
        try {
            let result = await getWalletOrder()
            if (result.revision === '0' && !window.WalletHost && wallets.length) {
                const active = new Set(wallets.filter(wallet => !wallet.deletedAt).map(wallet => wallet.id))
                const saved = readWalletOrder().filter(id => active.has(id))
                if (saved.length > 1) result = await saveWalletOrder(saved, true)
            }
            if (alive.current) applyOrder(result)
        } catch {
            return
        }
    }, [applyOrder])

    useEffect(() => {
        try {
            localStorage.setItem(WALLET_ORDER, JSON.stringify(walletOrder))
        } catch {
            return
        }
    }, [walletOrder])

    const orderBootstrap = useRef(false)
    useEffect(() => {
        if (!data || orderBootstrap.current) return
        orderBootstrap.current = true
        void syncOrder(data.wallets)
    }, [data, syncOrder])

    useEffect(() => {
        const sync = () => { void syncOrder() }
        window.addEventListener('wallet-order-changed', sync)
        window.addEventListener('online', sync)
        return () => {
            window.removeEventListener('wallet-order-changed', sync)
            window.removeEventListener('online', sync)
        }
    }, [syncOrder])

    const wallets = useMemo(() => {
        const list = data?.wallets ?? NONE
        const rank = new Map(walletOrder.map((id, index) => [id, index]))
        const active = list.filter(wallet => !wallet.deletedAt)
        active.sort((first, second) => (rank.get(first.id) ?? rank.size) - (rank.get(second.id) ?? rank.size))
        return [...active, ...list.filter(wallet => wallet.deletedAt)]
    }, [data?.wallets, walletOrder])

    const reorderWallets = (ids, commit) => {
        if (ids) {
            pendingIds.current = ids
            setWalletOrder(ids)
        }
        if (!commit || !pendingIds.current) return
        const order = pendingIds.current
        pendingIds.current = null
        writingOrder.current = true
        setOrderError('')
        const request = orderWrites.current.then(async () => {
            try {
                const result = await saveWalletOrder(order)
                if (orderWrites.current === request) {
                    writingOrder.current = false
                    if (alive.current) {
                        applyOrder(result)
                        void syncOrder()
                    }
                }
            } catch {
                if (orderWrites.current !== request) return
                writingOrder.current = false
                if (alive.current) {
                    setOrderError('Could not save wallet order. Try moving the wallet again.')
                    void syncOrder()
                }
            }
        })
        orderWrites.current = request
    }
    const allNetworks = data?.networks ?? NONE
    const lost = savedView.walletId && !wallets.some((item) => item.id === savedView.walletId)
    const view = lost ? { ...savedView, screen: 'home', walletId: null } : savedView
    const shown = wallets.filter((wallet) => Boolean(wallet.deletedAt) === (view.list === 'deleted'))
    const wallet = wallets.find((item) => item.id === view.walletId) ?? (view.screen === 'home' && view.list === 'active' ? shown[0] : null)
    const activeIds = wallets.filter((item) => !item.deletedAt).map((item) => item.id)
    const livePrices = useLivePrices()
    const { balances, loadWallet, loadChain } = useBalances(allNetworks, wallets, wallet?.id ?? null, activeIds)
    const networks = useMemo(() => enabledNetworks(wallet, allNetworks), [wallet, allNetworks])
    const curated = useMemo(() => symbolsOn(networks), [networks])
    const own = listedHeld(balances[wallet?.id])
    const symbols = [...curated, ...own]
    const held = [...new Set([...activeIds, wallet?.id].filter(Boolean).flatMap((id) => listedHeld(balances[id])))]
    const tokenPrices = useTokenPrices(held)
    const prices = { ...tokenPrices, ...livePrices }
    const { marks, change: changeMark } = useMarks(wallet?.id ?? '')
    const allSymbols = useMemo(() => symbolsOn(allNetworks), [allNetworks])

    useEffect(() => {
        const refreshWallet = event => {
            if (event.detail.section !== 'wallet') return
            event.detail.waitUntil(Promise.allSettled([load(), syncOrder(), ...(wallet ? [loadWallet(wallet.id)] : [])]))
        }
        window.addEventListener('civenth-refresh', refreshWallet)
        return () => window.removeEventListener('civenth-refresh', refreshWallet)
    }, [load, syncOrder, wallet, loadWallet])

    if (!data) {
        return (
            <div className={styles.center}>
                {error ? (
                    <>
                        <p>{error}</p>
                        <RetryButton onRetry={load} />
                    </>
                ) : <Spinner size={28} />}
            </div>
        )
    }

    const { keyring } = data
    const chosenId = wallet?.id ?? null
    const saveWallet = (next) => setData((previous) => ({
        ...previous,
        wallets: previous.wallets.some((item) => item.id === next.id)
            ? previous.wallets.map((item) => (item.id === next.id ? next : item))
            : [...previous.wallets, next],
    }))

    const totalText = (id) => {
        const known = [balances[id], [...allSymbols, ...listedHeld(balances[id])], enabledNetworks(wallets.find((item) => item.id === id), allNetworks), prices]
        const total = totalDollars(...known)
        if (total === null) return null
        return `${dollarsOrDash(total)}${isPartial(...known) ? '+' : ''}`
    }

    const remove = async () => {
        saveWallet(await deleteWallet(chosenId))
        replace({ screen: 'home', list: 'active', walletId: null })
    }
    const restore = async () => {
        saveWallet(await restoreWallet(chosenId))
        replace({ screen: 'home', list: 'active', walletId: chosenId })
    }
    const needsSetup = networks.length < allNetworks.length
    const openSetup = () => open({ screen: 'walletSetup', walletId: wallet.id })
    const common = { wallet, wallets, networks, allNetworks, symbols, keyring, prices, marks, onMark: changeMark, balances: balances[wallet?.id] ?? null, symbol: symbols.includes(view.coin) ? view.coin : null, onBack: back, onRefresh: loadWallet }

    const pane = () => {
        if (view.screen === 'appearance') return <WalletAppearancePage onBack={back} />
        if (view.screen === 'add') return <AddWalletPage onChoose={(screen) => replace({ screen })} onBack={back} />
        if (view.screen === 'create' || view.screen === 'import') {
            return (
                <CreateWalletPage
                    key={view.screen}
                    existing={view.screen === 'import'}
                    networks={allNetworks}
                    onCreated={saveWallet}
                    onDone={(id) => replace({ screen: 'wallet', list: 'active', walletId: id, coin: null })}
                    onBack={back}
                />
            )
        }
        if (!wallet) {
            return <p className={styles.empty}>{view.list === 'deleted' ? (shown.length ? 'Select a deleted wallet' : 'No deleted wallets') : 'Create your first wallet to send and receive coins'}</p>
        }
        if (view.screen === 'password') return <WalletPasswordPage key={wallet.id} wallet={wallet} onBack={back} />
        const setupScreen = view.screen === 'walletSetup' || view.screen === 'networks'
        if (setupScreen && needsSetup) {
            return <WalletSetupPage key={wallet.id} {...common} onSaved={(next, stillOpen) => { saveWallet(next); if (stillOpen) back() }} />
        }
        if (view.screen === 'walletSettings' || setupScreen) {
            return <WalletSettingsPage key={wallet.id} {...common} needsSetup={needsSetup} onSetup={openSetup}
                onOpen={(screen) => open({ screen, coin: null, walletId: wallet.id })} onDelete={remove} onRestore={restore} />
        }
        if (view.screen === 'swap') {
            const preset = view.swapPreset ?? null
            return <SwapPage key={wallet.id} {...common} preset={preset} onHistory={() => open({ screen: 'history', coin: null, walletId: wallet.id })} onSetup={openSetup} onDone={() => (preset ? back() : replace({ screen: 'history', coin: null }))} />
        }
        if (view.screen === 'tokens') return <TokensPage key={wallet.id} {...common} />
        if (view.screen === 'edit') return <EditWalletPage key={wallet.id} {...common} onSaved={(next) => { saveWallet(next); back() }} />
        if (view.screen === 'phrase') return <PhrasePage key={wallet.id} {...common} />
        if (view.screen === 'receive') {
            const receiveSymbols = [...allSymbols, ...own]
            return <ReceivePage key={wallet.id} {...common} networks={allNetworks} symbols={receiveSymbols}
                symbol={receiveSymbols.includes(view.coin) ? view.coin : null} onSetup={openSetup} chosenId={view.receiveChain}
                onNetwork={(receiveChain) => replace({ receiveChain })}
                onChooseCoin={(coin) => replace({ coin: coin || null, receiveChain: null })} />
        }
        if (view.screen === 'history') return <HistoryPage key={wallet.id + view.coin} {...common} />
        if (view.screen === 'coin' && symbols.includes(view.coin)) {
            return <CoinPage key={wallet.id + view.coin} {...common} onOpen={(screen) => open({ screen })} />
        }
        if (view.screen === 'send' || view.screen === 'transfer') {
            return (
                <SendPage
                    key={wallet.id + view.screen + view.coin}
                    {...common}
                    internal={view.screen === 'transfer'}
                    draft={view.sendDraft ?? null}
                    onSwapForFee={(preset, draft) => open({ screen: 'swap', swapPreset: preset }, { sendDraft: draft })}
                    onChooseCoin={(coin) => open({ coin })}
                    onDone={() => replace({ screen: 'history', coin: null })}
                    onHistory={() => replace({ screen: 'history', coin: null })}
                />
            )
        }
        return (
            <WalletDetailPage
                key={wallet.id}
                {...common}
                onOpen={(screen) => open({ screen, coin: null, walletId: wallet.id })}
                onRetryNetworks={(ids) => Promise.all(ids.map(id => loadChain(wallet.id, id)))}
                onOpenCoin={(coin) => open({ screen: 'coin', coin, walletId: wallet.id })}
            />
        )
    }

    return (
        <div className={view.screen === 'home' ? styles.page : `${styles.page} ${styles.paneOpen}`}>
            <div className={styles.side}>
                <WalletListPage
                    wallets={wallets}
                    onReorder={reorderWallets}
                    orderError={orderError}
                    testnet={allNetworks.some((network) => network.testnet)}
                    totalOf={totalText}
                    list={view.list}
                    activeId={addScreens.includes(view.screen) ? null : chosenId}
                    onSettings={() => { if (view.screen !== 'appearance') open({ screen: 'appearance' }) }}
                    onList={(list) => (view.screen === 'home' ? replace : open)({ screen: 'home', list, walletId: null, coin: null })}
                    onOpenWallet={(id) => {
                        if (!window.matchMedia('(max-width: 768px)').matches) {
                            if (view.screen !== 'home' || view.walletId !== id) root({ list: view.list, walletId: id })
                        } else if (view.screen !== 'wallet' || view.walletId !== id) {
                            open({ screen: 'wallet', list: view.list, walletId: id, coin: null })
                        }
                    }}
                    onAdd={(screen) => open({ screen, walletId: null, coin: null })}
                    onBack={back}
                />
            </div>
            <main key={window.WalletHost ? [view.screen, view.coin, view.walletId].join('/') : undefined} className={styles.pane}>{nativeVisible || !privateScreens.has(view.screen) ? pane() : null}</main>
        </div>
    )
}

export default function WalletPage() {
    return <WalletContents />
}
