import { networkOf } from '../networks'

const TIMEOUT = 60000

function ask(message) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
        const close = () => {
            clearTimeout(timer)
            worker.terminate()
        }
        const timer = setTimeout(() => {
            worker.terminate()
            reject(new Error('This is taking too long. Try again.'))
        }, TIMEOUT)
        worker.onmessage = ({ data }) => {
            close()
            if (data.error) reject(new Error(data.error))
            else resolve(data.result)
        }
        worker.onerror = () => {
            close()
            reject(new Error('This part of the wallet could not be loaded. Check your connection.'))
        }
        worker.postMessage(message)
    })
}

function plain({ chainId, kind, native, testnet }) {
    const { core, prefix, network, denom } = networkOf(chainId).extra ?? {}
    return { chainId, kind, native, testnet, core, prefix, network, denom }
}

export function otherNetworks(networks) {
    return networks.filter((network) => network.kind !== 'evm')
}

export function deriveAddresses(phrase, networks) {
    return ask({ action: 'addresses', phrase, networks: otherNetworks(networks).map(plain) })
}

export function isValidAddress(address, network) {
    return ask({ action: 'valid', address, network: plain(network) })
}

export function solanaTokenAddress(owner, mint) {
    return ask({ action: 'tokenAddress', owner, mint })
}

export function planTransfer(order) {
    return ask({ action: 'plan', order: { ...order, network: plain(order.network) } })
}

export function signOrder(phrase, order) {
    return ask({ action: 'sign', phrase, order: { ...order, network: plain(order.network) } })
}
