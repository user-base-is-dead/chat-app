import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import styles from './WalletForm.module.css'
import CopyIcon from '../../../../components/Icons/CopyIcon'
import CoinLogo, { NetworkLogo } from '../components/CoinLogo'
import NetworkPicker from '../components/NetworkPicker'
import ChoicePicker from '../components/ChoicePicker'
import ScreenHeader from '../components/ScreenHeader'
import { copyText } from '../copyText'
import { isWrapped, labelOf, networksOf, symbolsOn } from '../crypto/coins'
import { addressOn } from '../crypto/networks'

function ReceivePage({ symbol, symbols = [], wallet, networks, chosenId, onNetwork, onChooseCoin, onSetup, onBack }) {
    const options = symbol ? networksOf(symbol, networks) : networks
    const [copied, setCopied] = useState('')
    const network = options.find(({ chainId }) => chainId === chosenId) ?? options[0]
    const address = network ? addressOn(wallet, network) : ''
    const wrapped = symbol && network && isWrapped(symbol, network.chainId)
    const unlocked = !wrapped
    const accepted = network ? (symbol ? [symbol] : symbolsOn([network])) : []

    const copy = async () => {
        if (!unlocked || !address) return
        setCopied(await copyText(address) ? 'Copied' : 'Could not copy')
        setTimeout(() => setCopied(''), 1500)
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title={symbol ? `Receive ${labelOf(symbol)}` : 'Receive'} onBack={onBack} />
            {onChooseCoin && <div className={styles.form}>
                <span className={styles.fieldTitle}>Token</span>
                <ChoicePicker label="Token" chosen={symbol ?? ''} onChoose={(value) => { setCopied(''); onChooseCoin(value) }} options={[
                    { value: '', label: 'All tokens' },
                    ...[...new Set(symbols)].map((item) => ({ value: item, label: labelOf(item), icon: <CoinLogo symbol={item} size={24} /> })),
                ]} />
            </div>}
            {network ? <div className={styles.form}>
                <span className={styles.fieldTitle}>Network</span>
                <NetworkPicker networks={options} chosen={network.chainId} onChoose={(value) => { setCopied(''); onNetwork(value) }} />
                <div className={styles.box}>
                    <span className={styles.coinTotal}>
                        {symbol ? <CoinLogo symbol={symbol} network={network} size={44} /> : <NetworkLogo network={network} size={44} />}
                        <span className={styles.receiveName}>
                            <span className={styles.boxTitle}>{wallet.name}</span>
                            <span className={styles.hint}>{network.name}</span>
                        </span>
                    </span>
                    {!unlocked ? <div className={styles.blockedQr} role="img" aria-label="QR code not allowed for this token and network">
                        <svg viewBox="0 0 21 21" aria-hidden="true" focusable="false">
                            <defs><pattern id="blocked-receive-pattern" width="3" height="3" patternUnits="userSpaceOnUse"><path d="M0 0h1v1H0zM2 1h1v2H2zM0 2h1v1H0z" fill="currentColor" /></pattern></defs>
                            <path d="M0 0h21v21H0z" fill="url(#blocked-receive-pattern)" />
                        </svg>
                        <strong className={styles.receiveStamp}>NOT ALLOWED</strong>
                    </div> : address ? <QRCodeSVG className={styles.receiveQr} value={address} size={208} marginSize={4} level="M" title={`${network.name} wallet address QR code`} /> : <p className={styles.hint}>This wallet still needs an address for this network.</p>}
                    {unlocked ? <span className={styles.fullAddress}>{address}</span> : <span className={styles.crossedAddress} aria-label="Wallet address hidden"><span aria-hidden="true">••••••••••••••••••••••••••••••</span></span>}
                    <span className={styles.hint}>{wrapped ? 'Selected token' : 'Supported tokens'}</span>
                    <div className={styles.tokenNames}>
                        {accepted.map((item) => <span key={item}><CoinLogo symbol={item} size={20} />{labelOf(item)}</span>)}
                    </div>
                </div>
                {wrapped && <p className={styles.error}>Not supported for native {symbol}. This is the BNB Smart Chain version of {symbol}. Do not send {symbol} from its own network here, it would be lost.</p>}
                {unlocked && !address
                    ? <button className={styles.primary} type="button" onClick={onSetup}>Complete wallet setup</button>
                    : <button className={styles.primary} type="button" disabled={!unlocked} onClick={copy}><CopyIcon />{copied || 'Copy address'}</button>}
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
