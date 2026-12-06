import { useState } from 'react'
import ResendIcon from '../../../../components/Icons/ResendIcon'
import Spinner from '../../../../components/Spinner/Spinner'
import styles from './WalletDetailPage.module.css'
import BalanceCard from '../components/BalanceCard'
import CoinList from '../components/CoinList'
import OtherTokens from '../components/OtherTokens'
import ScreenHeader from '../components/ScreenHeader'
import { HistoryIcon, ReceiveIcon, SendOutIcon, SwapIcon } from '../components/WalletIcons'
import { dayChange, heldSymbols, isPartial, totalDollars } from '../crypto/holdings'
import { useDaySeries } from '../usePrices'

const actions = [
    { label: 'Send', Icon: SendOutIcon, screen: 'send' },
    { label: 'Receive', Icon: ReceiveIcon, screen: 'receive' },
    { label: 'Swap', Icon: SwapIcon, screen: 'swap' },
    { label: 'History', Icon: HistoryIcon, screen: 'history' },
]

function WalletDetailPage({ wallet, networks, symbols, balances, prices, marks, onBack, onRefresh, onRetryNetworks, onOpen, onOpenCoin }) {
    const [retrying, setRetrying] = useState(false)
    const held = heldSymbols(balances, symbols, networks)
    const tracked = [...new Set(['USDT', ...held])].filter((symbol) => symbols.includes(symbol))
    const series = useDaySeries(tracked, prices)
    const total = totalDollars(balances, symbols, networks, prices)
    const partial = isPartial(balances, symbols, networks, prices)
    const change = total !== null ? dayChange(balances, tracked, networks, prices, series) : null
    const failed = networks.filter(network => balances?.[network.chainId]?.failed)
    const failureText = failed.length === 1 ? `Could not update ${failed[0].name}` : `${failed.length} networks need an update`
    const retryFailed = async () => {
        setRetrying(true)
        try {
            await onRetryNetworks(failed.map(network => network.chainId))
        } finally {
            setRetrying(false)
        }
    }

    return (
        <div className={styles.overview}>
            <ScreenHeader title={wallet.deletedAt ? 'Deleted wallet' : 'Wallet'} onBack={onBack} phoneOnly />
            <div className={styles.summary}>
                <BalanceCard
                    wallet={wallet}
                    testnet={networks.some((network) => network.testnet)}
                    total={total}
                    partial={partial}
                    change={change}
                    refreshing={failed.length < networks.length}
                    onSettings={() => onOpen('walletSettings')}
                    onRefresh={() => onRefresh(wallet.id)}
                >
                    <div className={styles.actions}>
                        {actions.map(({ label, Icon, screen }) => (
                            <button key={screen} className={screen === 'send' ? `${styles.action} ${styles.main}` : styles.action} type="button" onClick={() => onOpen(screen)}>
                                <span className={styles.actionIcon}><Icon /></span>
                                {label}
                            </button>
                        ))}
                    </div>
                </BalanceCard>

            </div>
            <section className={styles.assets}>
                <div className={styles.assetHeader}>
                    <h2>Assets</h2>
                    {(failed.length > 0 || retrying) && <div className={styles.assetStatus}>
                        <span title={failed.map(network => network.name).join(', ')} role="status">{retrying ? 'Updating…' : failureText}</span>
                        <button className={styles.assetRetry} type="button" aria-label="Retry failed balances"
                            disabled={retrying} onClick={retryFailed}>{retrying ? <Spinner size={16} /> : <ResendIcon />}</button>
                    </div>}
                </div>
                <CoinList symbols={symbols} networks={networks} balances={balances} prices={prices} marks={marks} onOpen={onOpenCoin} onRetryNetworks={onRetryNetworks} onManage={() => onOpen('tokens')} />
                <OtherTokens key={wallet.id} networks={networks} balances={balances} />
            </section>
        </div>
    )
}

export default WalletDetailPage
