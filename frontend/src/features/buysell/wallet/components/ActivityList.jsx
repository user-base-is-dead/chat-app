import styles from './ActivityList.module.css'
import CoinLogo from './CoinLogo'
import { ReceiveIcon, SendOutIcon } from './WalletIcons'
import { dollarsOrDash, shortAddress, shortAmount, toNumber } from '../crypto/amounts'
import { coinOf } from '../crypto/coins'
import { transferLink } from '../crypto/networks'

const statusLabels = { pending: 'Pending', failed: 'Failed' }

function ActivityList({ items, wallets, networks, prices }) {
    const nameOf = (address) => wallets.find((item) => item.address.toLowerCase() === address.toLowerCase())?.name ?? shortAddress(address)

    return (
        <ul className={styles.list}>
            {items.map((item) => {
                const network = networks.find(({ chainId }) => chainId === item.chainId)
                const coin = coinOf(item.chainId, item.asset)
                if (!network || !coin) return null
                const incoming = item.direction === 'in'
                const amount = BigInt(item.amount)
                const price = prices[item.asset]?.price
                const fee = BigInt(item.networkFee ?? 0) + BigInt(item.serviceFee ?? 0)
                return (
                    <li key={item.id}>
                        <a className={styles.row} href={item.hash ? transferLink(item.chainId, item.hash) : undefined} target="_blank" rel="noreferrer">
                            <CoinLogo symbol={item.asset} network={network} size={40} />
                            <span className={styles.text}>
                                <span className={incoming ? `${styles.name} ${styles.in}` : styles.name}>{incoming ? <ReceiveIcon /> : <SendOutIcon />}{incoming ? 'Received' : 'Sent'}</span>
                                <span className={styles.hint}>{incoming ? 'From' : 'To'} {nameOf(item.peer)}</span>
                                <span className={styles.hint}>{network.name}</span>
                                <span className={styles.hint}>{new Date(item.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                            </span>
                            <span className={styles.end}>
                                <span className={incoming ? `${styles.amount} ${styles.in}` : styles.amount}>{incoming ? '+' : '−'}{shortAmount(amount, coin.decimals)} {item.asset}</span>
                                <span className={styles.hint}>{price ? dollarsOrDash(toNumber(amount, coin.decimals) * price) : '–'}</span>
                                {fee > 0n && <span className={styles.hint}>Fee {shortAmount(fee, coinOf(item.chainId, item.feeAsset)?.decimals ?? 18)} {item.feeAsset}</span>}
                                {statusLabels[item.status] && <span className={`${styles.hint} ${styles[item.status]}`}>{statusLabels[item.status]}</span>}
                            </span>
                        </a>
                    </li>
                )
            })}
        </ul>
    )
}

export default ActivityList
