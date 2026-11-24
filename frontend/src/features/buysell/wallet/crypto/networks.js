import extras from './networks.json'

const gwei = 10n ** 9n

const networks = {
    56: { explorer: 'https://bscscan.com', maxGasPrice: 50n * gwei },
    1: { explorer: 'https://etherscan.io', maxGasPrice: 500n * gwei },
    137: { explorer: 'https://polygonscan.com', maxGasPrice: 3000n * gwei },
    42161: { explorer: 'https://arbiscan.io', maxGasPrice: 100n * gwei },
    8453: { explorer: 'https://basescan.org', maxGasPrice: 100n * gwei, extraFee: 2n * 10n ** 13n },
    10: { explorer: 'https://optimistic.etherscan.io', maxGasPrice: 100n * gwei, extraFee: 2n * 10n ** 13n },
    43114: { explorer: 'https://snowtrace.io', maxGasPrice: 500n * gwei },
    97: { explorer: 'https://testnet.bscscan.com', maxGasPrice: 50n * gwei },
    11155111: { explorer: 'https://sepolia.etherscan.io', maxGasPrice: 500n * gwei },
    80002: { explorer: 'https://amoy.polygonscan.com', maxGasPrice: 3000n * gwei },
    421614: { explorer: 'https://sepolia.arbiscan.io', maxGasPrice: 100n * gwei },
    84532: { explorer: 'https://sepolia.basescan.org', maxGasPrice: 100n * gwei, extraFee: 2n * 10n ** 13n },
    11155420: { explorer: 'https://sepolia-optimism.etherscan.io', maxGasPrice: 100n * gwei, extraFee: 2n * 10n ** 13n },
    43113: { explorer: 'https://testnet.snowtrace.io', maxGasPrice: 500n * gwei },
    1000000000: { link: (hash) => `https://mempool.space/tx/${hash}` },
    1000000001: { link: (hash) => `https://mempool.space/signet/tx/${hash}` },
    1000000020: { link: (hash) => `https://litecoinspace.org/tx/${hash}` },
    1000000021: { link: (hash) => `https://litecoinspace.org/testnet/tx/${hash}` },
    1000000030: { link: (hash) => `https://dogechain.info/tx/${hash}` },
    1000001440: { link: (hash) => `https://xrpscan.com/tx/${hash}` },
    1000001441: { link: (hash) => `https://testnet.xrpl.org/transactions/${hash}` },
    1000001950: { link: (hash) => `https://tronscan.org/#/transaction/${hash}` },
    1000001951: { link: (hash) => `https://nile.tronscan.org/#/transaction/${hash}` },
    1000005010: { link: (hash) => `https://solscan.io/tx/${hash}` },
    1000005011: { link: (hash) => `https://solscan.io/tx/${hash}?cluster=devnet` },
    1000006070: { link: (hash) => `https://tonviewer.com/transaction/${hexOf(hash)}` },
    1000006071: { link: (hash) => `https://testnet.tonviewer.com/transaction/${hexOf(hash)}` },
}

for (const extra of extras) {
    networks[extra.chainId] = {
        link: (hash) => extra.link.replace('{hash}', hash),
        maxGasPrice: BigInt(extra.maxGwei ?? 0) * gwei,
        extraFee: BigInt(extra.extraFee ?? 0),
        extra,
    }
}

function hexOf(hash) {
    return Array.from(atob(hash), (letter) => letter.charCodeAt(0).toString(16).padStart(2, '0')).join('')
}

export function addressOn(wallet, network) {
    return network.kind === 'evm' ? wallet.address : wallet.addresses?.[network.chainId] ?? null
}

export function enabledNetworks(wallet, networks) {
    return networks.filter((network) => network.kind === 'evm' || (wallet && addressOn(wallet, network)))
}

export function networkOf(chainId) {
    const network = networks[chainId]
    if (!network) throw new Error('This network is not supported')
    return network
}

export function transferLink(chainId, hash) {
    const network = networkOf(chainId)
    return network.link ? network.link(hash) : `${network.explorer}/tx/${hash}`
}
