import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import styles from './WalletForm.module.css'
import CopyIcon from '../../../../components/Icons/CopyIcon'
import CoinLogo, { NetworkLogo } from '../components/CoinLogo'
import NetworkPicker from '../components/NetworkPicker'
import ScreenHeader from '../components/ScreenHeader'
import { copyText } from '../copyText'
import { isWrapped, labelOf, networksOf, symbolsOn } from '../crypto/coins'
import { addressOn } from '../crypto/networks'

function ReceivePage({ symbol, symbols = [], wallet, networks, chosenId, onNetwork, onChooseCoin, onBack }) {
    const options = symbol ? networksOf(symbol, networks) : networks
    const [copied, setCopied] = useState('')
    const network = options.find(({ chainId }) => chainId === chosenId) ?? options[0]
    const address = network ? addressOn(wallet, network) : ''
    const wrapped = symbol && network && isWrapped(symbol, network.chainId)
    const accepted = network ? (symbol ? [symbol] : symbolsOn([network])) : []

    const copy = async () => {
        setCopied(await copyText(address) ? 'Copied' : 'Could not copy')
        setTimeout(() => setCopied(''), 1500)
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title={symbol ? `Receive ${labelOf(symbol)}` : 'Receive'} onBack={onBack} />
            {onChooseCoin && <label className={styles.fieldTitle}>Token
                <select className={styles.input} value={symbol ?? ''} onChange={(event) => onChooseCoin(event.target.value)}>
                    <option value="">All tokens</option>
                    {[...new Set(symbols)].map((item) => <option key={item} value={item}>{labelOf(item)}</option>)}
                </select>
            </label>}
            {network ? <div className={styles.form}>
                <div className={styles.box}>
                    <span className={styles.coinTotal}>
                        {symbol ? <CoinLogo symbol={symbol} network={network} size={44} /> : <NetworkLogo network={network} size={44} />}
                        <span className={styles.boxTitle}>{wallet.name}</span>
                    </span>
                    {address ? <QRCodeSVG className={styles.receiveQr} value={address} size={208} marginSize={4} level="M" title={`${network.name} wallet address QR code`} /> : <p className={styles.hint}>Enable this network in wallet settings to get its address.</p>}
                    <strong>{network.name}</strong>
                    <span className={styles.fullAddress}>{address}</span>
                    <span className={styles.hint}>Supported tokens</span>
                    <div className={styles.tokenNames}>
                        {accepted.map((item) => <span key={item}><CoinLogo symbol={item} size={20} />{labelOf(item)}</span>)}
                    </div>
                </div>
                {wrapped && <p className={styles.error}>This is the BNB Smart Chain version of {symbol}. Do not send {symbol} from its own network here, it would be lost.</p>}
                <button className={styles.primary} type="button" disabled={!address} onClick={copy}><CopyIcon />{copied || 'Copy address'}</button>
                <span className={styles.fieldTitle}>Network</span>
                <NetworkPicker networks={options} chosen={network.chainId} onChoose={onNetwork} />
                <p className={styles.hint}>
                    {network.kind === 'evm'
                        ? 'This address starts with 0x and is the same on every network in the list whose address starts with 0x, except Aptos and Sui. Coins sent to it on any other network, such as Tron or Bitcoin, can be lost.'
                        : `This address is only for ${network.name}. Coins sent to it on any other network can be lost.`}
                </p>
            </div> : <p className={styles.hint}>No supported network is available for this token.</p>}
        </div>
    )
}

export default ReceivePage
