import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import styles from './WalletPage.module.css'
import Spinner from '../../../../components/Spinner/Spinner'
import { deleteWallet, getWallets, restoreWallet } from '../api/wallets'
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
import NetworksPage from './NetworksPage'
import ContactsPage from './ContactsPage'
import TokensPage from './TokensPage'
import SwapScreen from './SwapScreen'
import PhrasePage from './PhrasePage'
import ReceivePage from './ReceivePage'
import SendPage from './SendPage'
import WalletDetailPage from './WalletDetailPage'
import WalletAppearancePage from './WalletAppearancePage'
import WalletListPage from './WalletListPage'

const addScreens = ['add', 'create', 'import']
const NONE = []

function WalletPage() {
    const [data, setData] = useState(null)
    const [error, setError] = useState('')
    const { view: savedView, open, replace, back } = useWalletView()
    const alive = useRef(true)

    const load = useCallback(() => getWallets()
        .then((next) => {
            if (!alive.current) return
            setData(next)
            setError('')
        })
        .catch((err) => alive.current && setError(err.message)), [])

    useEffect(() => {
        alive.current = true
        load()
        return () => {
            alive.current = false
        }
    }, [load])

    const wallets = data?.wallets ?? NONE
    const allNetworks = data?.networks ?? NONE
    const lost = savedView.walletId && !wallets.some((item) => item.id === savedView.walletId)
    const view = lost ? { ...savedView, screen: 'home', walletId: null } : savedView
    const shown = wallets.filter((wallet) => Boolean(wallet.deletedAt) === (view.list === 'deleted'))
    const wallet = wallets.find((item) => item.id === view.walletId) ?? (view.screen === 'home' && view.list === 'active' ? shown[0] : null)
    const activeIds = wallets.filter((item) => !item.deletedAt).map((item) => item.id)
    const livePrices = useLivePrices()
    const { balances, loadWallet } = useBalances(allNetworks, wallets, wallet?.id ?? null, activeIds)
    const networks = useMemo(() => enabledNetworks(wallet, allNetworks), [wallet, allNetworks])
    const curated = useMemo(() => symbolsOn(networks), [networks])
    const own = listedHeld(balances[wallet?.id])
    const symbols = [...curated, ...own]
    const held = [...new Set([...activeIds, wallet?.id].filter(Boolean).flatMap((id) => listedHeld(balances[id])))]
    const tokenPrices = useTokenPrices(held)
    const prices = { ...tokenPrices, ...livePrices }
    const { marks, change: changeMark } = useMarks(wallet?.id ?? '')
    const allSymbols = useMemo(() => symbolsOn(allNetworks), [allNetworks])

    if (!data) {
        return (
            <div className={styles.center}>
                {error ? (
                    <>
                        <p>{error}</p>
                        <button className={styles.retry} type="button" onClick={load}>Try again</button>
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
        return `${dollarsOrDash(total)}${total !== null && isPartial(...known) ? '+' : ''}`
    }

    const remove = async () => {
        saveWallet(await deleteWallet(chosenId))
        replace({ screen: 'home', list: 'active', walletId: null })
    }
    const restore = async () => {
        saveWallet(await restoreWallet(chosenId))
        replace({ screen: 'home', list: 'active', walletId: chosenId })
    }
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
                    keyring={keyring}
                    onKeyring={(next) => setData((previous) => ({ ...previous, keyring: next }))}
                    onStale={load}
                    onCreated={saveWallet}
                    onDone={(id) => replace({ screen: 'wallet', list: 'active', walletId: id, coin: null })}
                    onBack={back}
                />
            )
        }
        if (!wallet) {
            return <p className={styles.empty}>{view.list === 'deleted' ? (shown.length ? 'Select a deleted wallet' : 'No deleted wallets') : 'Create your first wallet to send and receive coins'}</p>
        }
        if (view.screen === 'walletSettings') return <WalletSettingsPage key={wallet.id} {...common} onOpen={(screen) => open({ screen, coin: null, walletId: wallet.id })} onDelete={remove} onRestore={restore} />
        if (view.screen === 'networks') return <NetworksPage key={wallet.id} {...common} onSaved={(next) => { saveWallet(next); back() }} />
        if (view.screen === 'swap') return <SwapScreen key={wallet.id} {...common} tab={view.swap ?? 'same'} onTab={(swap) => replace({ swap })} onNetworks={() => open({ screen: 'networks', coin: null, walletId: wallet.id })} onDone={() => replace({ screen: 'history', coin: null })} />
        if (view.screen === 'tokens') return <TokensPage key={wallet.id} {...common} />
        if (view.screen === 'contacts') return <ContactsPage key={wallet.id} {...common} />
        if (view.screen === 'edit') return <EditWalletPage key={wallet.id} {...common} onSaved={(next) => { saveWallet(next); back() }} />
        if (view.screen === 'phrase') return <PhrasePage key={wallet.id} {...common} />
        if (view.screen === 'receive') return <ReceivePage key={wallet.id + view.coin} {...common} chosenId={view.receiveChain} onNetwork={(receiveChain) => replace({ receiveChain })} onChooseCoin={(coin) => replace({ coin: coin || null, receiveChain: null })} />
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
                    onChooseCoin={(coin) => open({ coin })}
                    onDone={() => replace({ screen: 'wallet', coin: null })}
                    onHistory={() => replace({ screen: 'history', coin: null })}
                />
            )
        }
        return (
            <WalletDetailPage
                key={wallet.id}
                {...common}
                onOpen={(screen) => open({ screen, coin: null, walletId: wallet.id })}
                onOpenCoin={(coin) => open({ screen: 'coin', coin, walletId: wallet.id })}
            />
        )
    }

    return (
        <div className={view.screen === 'home' ? styles.page : `${styles.page} ${styles.paneOpen}`}>
            <div className={styles.side}>
                <WalletListPage
                    wallets={wallets}
                    testnet={allNetworks.some((network) => network.testnet)}
                    totalOf={totalText}
                    list={view.list}
                    activeId={addScreens.includes(view.screen) ? null : chosenId}
                    onSettings={() => { if (view.screen !== 'appearance') open({ screen: 'appearance' }) }}
                    onList={(list) => (view.screen === 'home' ? replace : open)({ screen: 'home', list, walletId: null, coin: null })}
                    onOpenWallet={(id) => (view.screen !== 'wallet' || view.walletId !== id) && open({ screen: 'wallet', list: view.list, walletId: id, coin: null })}
                    onAdd={(screen) => open({ screen, walletId: null, coin: null })}
                    onBack={back}
                />
            </div>
            <main key={window.WalletHost ? [view.screen, view.coin, view.walletId].join('/') : undefined} className={styles.pane}>{pane()}</main>
        </div>
    )
}

export default WalletPage
