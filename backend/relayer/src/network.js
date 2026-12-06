import { createPublicClient, defineChain, fallback, http } from 'viem'

const networks = {
    testnet: {
        chainId: 97,
        name: 'BNB Smart Chain Testnet',
        hosts: ['https://bsc-testnet-rpc.publicnode.com', 'https://data-seed-prebsc-1-s1.bnbchain.org:8545'],
        usdt: '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd',
    },
    mainnet: {
        chainId: 56,
        name: 'BNB Smart Chain',
        hosts: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.bnbchain.org'],
        usdt: '0x55d398326f99059fF775485246999027B3197955',
    },
}

export const network = networks[process.env.CIVENTH_WALLET_NETWORK ?? 'testnet']
if (!network) throw new Error('CIVENTH_WALLET_NETWORK must be testnet or mainnet')

const hosts = process.env.CIVENTH_WALLET_RPC ? [process.env.CIVENTH_WALLET_RPC] : network.hosts

export const SWAP_ROUTER = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5'

export const ACCOUNT_CODE = '0xe6Cae83BdE06E4c305530e199D7217f42808555B'

export const chain = defineChain({
    id: network.chainId,
    name: network.name,
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: { default: { http: hosts } },
})

export const transport = fallback(hosts.map((host) => http(host, { timeout: 8000, retryCount: 1 })))

export const client = createPublicClient({ chain, transport })
