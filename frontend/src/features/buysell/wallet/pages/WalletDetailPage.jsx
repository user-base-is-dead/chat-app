import styles from './WalletDetailPage.module.css'
import BalanceCard from '../components/BalanceCard'
import CoinList from '../components/CoinList'
import OtherTokens from '../components/OtherTokens'
import { NetworkLogo } from '../components/CoinLogo'
import ChevronIcon from '../../../../components/Icons/ChevronIcon'
import ScreenHeader from '../components/ScreenHeader'
import { HistoryIcon, ReceiveIcon, SendOutIcon, SwapIcon } from '../components/WalletIcons'
import { heldSymbols, holdingPoints, isPartial, totalDollars } from '../crypto/holdings'
import { useActivity } from '../useActivity'
import { useDaySeries } from '../usePrices'

const actions = [
    { label: 'Send', Icon: SendOutIcon, screen: 'send' },
    { label: 'Receive', Icon: ReceiveIcon, screen: 'receive' },
    { label: 'Swap', Icon: SwapIcon, screen: 'swap' },
    { label: 'History', Icon: HistoryIcon, screen: 'history' },
]

function WalletDetailPage({ wallet, networks, allNetworks, symbols, balances, prices, marks, onBack, onRefresh, onOpen, onOpenCoin }) {
    const changes = useActivity(wallet.id)
    const held = heldSymbols(balances, symbols, networks)
    const moved = [...new Set(changes.map((change) => change.asset))]
    const tracked = [...new Set(['USDT', ...held, ...moved])].filter((symbol) => symbols.includes(symbol))
    const series = useDaySeries(tracked, prices)
    const total = totalDollars(balances, symbols, networks, prices)
    const partial = isPartial(balances, symbols, networks, prices)
    const now = prices.USDT?.at ?? 0
    const points = total !== null && !partial && held.every((symbol) => series[symbol]?.length)
        ? holdingPoints({ balances, changes, series, symbols: tracked, networks, since: wallet.createdAt, now })
        : []
    const off = allNetworks.filter((network) => !networks.includes(network))
    const failed = networks.filter((network) => balances?.[network.chainId]?.failed && (!network.extra || Object.values(balances[network.chainId].coins ?? {}).some((amount) => amount > 0n)))

    return (
        <div className={styles.overview}>
            <ScreenHeader title={wallet.deletedAt ? 'Deleted wallet' : 'Wallet'} onBack={onBack} phoneOnly />
            <section className={styles.summary} aria-label="Wallet balance and actions">
                <BalanceCard
                    wallet={wallet}
                    testnet={networks.some((network) => network.testnet)}
                    total={total}
                    partial={partial}
                    points={points}
                    moves={changes.length > 0}
                    isNew={Boolean(series.USDT?.length) && wallet.createdAt > series.USDT[0].at}
                    refreshing={failed.length < networks.length}
                    onSettings={() => onOpen('walletSettings')}
                    onRefresh={() => onRefresh(wallet.id)}
                />
                {failed.length > 0 && <p className={styles.warning}>Could not update {failed.map((network) => network.name).join(', ')}. Trying again.</p>}

                {off.length > 0 && (
                    <button className={styles.turnOn} type="button" onClick={() => onOpen('networks')}>
                        <span className={styles.turnOnLogos}>{off.slice(0, 8).map((network) => <NetworkLogo key={network.chainId} network={network} size={22} />)}</span>
                        <span>Turn on {off.length} more networks</span>
                        <ChevronIcon />
                    </button>
                )}

                <div className={styles.actions}>
                    {actions.map(({ label, Icon, screen }) => (
                        <button key={screen} className={styles.action} type="button" onClick={() => onOpen(screen)}>
                            <span className={styles.actionIcon}><Icon /></span>
                            {label}
                        </button>
                    ))}
                </div>

            </section>
            <section className={styles.assets}>
                <h2>Assets</h2>
                <CoinList symbols={symbols} networks={networks} balances={balances} prices={prices} marks={marks} onOpen={onOpenCoin} onManage={() => onOpen('tokens')} />
                <OtherTokens key={wallet.id} networks={networks} balances={balances} />
            </section>
        </div>
    )
}

export default WalletDetailPage
