import styles from './CoinLogo.module.css'
import { labelOf } from '../crypto/coins'
import { isListedId } from '../crypto/listed'
import extras from '../crypto/networks.json'
import { useTokenLogo } from '../useTokenLogo'
import arbitrum from '../../../../assets/networks/arbitrum.svg'
import avalanche from '../../../../assets/networks/avalanche.svg'
import base from '../../../../assets/networks/base.svg'
import bnbChain from '../../../../assets/networks/bnb-chain.svg'
import ethereum from '../../../../assets/networks/ethereum.svg'
import optimism from '../../../../assets/networks/optimism.svg'
import polygon from '../../../../assets/networks/polygon.svg'
import bitcoin from '../../../../assets/coins/btc.svg'
import dogecoin from '../../../../assets/coins/doge.svg'
import litecoin from '../../../../assets/coins/ltc.svg'
import ripple from '../../../../assets/coins/xrp.svg'
import solana from '../../../../assets/coins/sol.svg'
import ton from '../../../../assets/coins/ton.svg'
import tron from '../../../../assets/coins/trx.svg'

const moreFiles = import.meta.glob('../../../../assets/networks/more/*.{svg,png}', { eager: true, import: 'default' })
const coinFiles = import.meta.glob('../../../../assets/coins/*.svg', { eager: true, import: 'default' })
const networkLogos = {
    56: bnbChain, 97: bnbChain,
    1: ethereum, 11155111: ethereum,
    137: polygon, 80002: polygon,
    42161: arbitrum, 421614: arbitrum,
    8453: base, 84532: base,
    10: optimism, 11155420: optimism,
    43114: avalanche, 43113: avalanche,
    1000000000: bitcoin, 1000000001: bitcoin,
    1000000020: litecoin, 1000000021: litecoin,
    1000000030: dogecoin,
    1000001440: ripple, 1000001441: ripple,
    1000001950: tron, 1000001951: tron,
    1000005010: solana, 1000005011: solana,
    1000006070: ton, 1000006071: ton,
    1100000005: coinFiles['../../../../assets/coins/dydx.svg'],
    1100000020: coinFiles['../../../../assets/coins/fet.svg'],
}

for (const [path, file] of Object.entries(moreFiles)) networkLogos[Number(path.match(/(\d+)\.\w+$/)[1])] = file
for (const extra of extras) {
    if (extra.testnet) networkLogos[extra.chainId] = networkLogos[extra.chainId - 1]
}
const nativeLogos = Object.fromEntries(extras.map((extra) => [extra.native, networkLogos[extra.chainId]]))

const squareLogos = new Set([8453, 84532])

export function NetworkLogo({ network, size = 20 }) {
    const file = networkLogos[network.chainId]
    if (!file) return <span className={styles.round} style={{ width: size, height: size }}><span className={styles.letter} style={{ fontSize: size * 0.5 }}>{network.name[0]}</span></span>
    return <img className={squareLogos.has(network.chainId) ? styles.square : styles.round} style={{ width: size, height: size }} src={file} alt={network.name} />
}

function CoinLogo({ symbol, network, size = 44 }) {
    const token = useTokenLogo(symbol)
    const label = labelOf(symbol)
    const file = token || (isListedId(symbol) ? '' : coinFiles[`../../../../assets/coins/${symbol.toLowerCase()}.svg`] ?? nativeLogos[symbol])
    const badge = network && networkLogos[network.chainId]
    return (
        <span className={styles.logo} style={{ width: size, height: size }}>
            {file ? <img className={styles.coin} src={file} alt={label} /> : <span className={styles.letter}>{label[0]}</span>}
            {badge && <img className={squareLogos.has(network.chainId) ? `${styles.network} ${styles.squareBadge}` : styles.network} src={badge} alt={network.name} />}
        </span>
    )
}

export default CoinLogo
