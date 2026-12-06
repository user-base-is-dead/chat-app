import { authorized as webRequest } from '../../../../api/client'
import { rememberTokens } from '../crypto/listed'

const pending = new Map()
let sequence = 0
const PAYMENT_TIMEOUT = { timeout: 45000 }
const BALANCE_TIMEOUT = { timeout: 20000 }
if (window.WalletHost) {
    window.walletReply = (id, result, error, code, status) => {
        const request = pending.get(id)
        if (!request) return
        pending.delete(id)
        clearTimeout(request.timer)
        if (error) request.reject(failure(error, code, status))
        else request.resolve(result)
    }
}

function failure(message, code, status) {
    return Object.assign(new Error(message), { code, status })
}

export async function walletRequest(path, { timeout, ...options } = {}) {
    if (!window.WalletHost) return await webRequest(path, { ...options, signal: timeout ? AbortSignal.timeout(timeout) : undefined })
    return await new Promise((resolve, reject) => {
        const id = ++sequence
        const timer = setTimeout(() => {
            pending.delete(id)
            reject(failure(options.method && options.method !== 'GET'
                ? 'The server has not confirmed this request. Check wallet history before trying again.'
                : 'The wallet server took too long to respond. Please try again.', 'timeout', 0))
        }, timeout ?? 60000)
        pending.set(id, { resolve, reject, timer })
        try {
            window.WalletHost.request(id, path, options.method ?? 'GET', JSON.stringify(options.body ?? null))
        } catch (error) {
            clearTimeout(timer)
            pending.delete(id)
            reject(error)
        }
    })
}

const authorized = walletRequest

export const getWalletOrder = () => authorized('/wallets/order')
export const saveWalletOrder = (ids, ifEmpty = false) => authorized('/wallets/order', { method: 'PUT', body: { ids, ifEmpty } })

export function getWallets() {
    return authorized('/wallets')
}

export function saveKeyring(keyring) {
    return authorized('/wallets/keyring', { method: 'POST', body: keyring })
}

export function saveWallet(wallet) {
    return authorized('/wallets', { method: 'POST', body: wallet })
}

export function updateWallet(walletId, changes) {
    return authorized(`/wallets/${walletId}`, { method: 'PATCH', body: changes })
}

export function deleteWallet(walletId) {
    return authorized(`/wallets/${walletId}`, { method: 'DELETE' })
}

export function restoreWallet(walletId) {
    return authorized(`/wallets/${walletId}/restore`, { method: 'POST' })
}

export async function getLockedPhrase(walletId) {
    const { lockedPhrase } = await authorized(`/wallets/${walletId}/phrase`)
    return lockedPhrase
}

export function getWalletProtection(walletId) {
    return authorized(`/wallets/${walletId}/phrase`)
}

export async function getBalances(walletId, chainId) {
    const { coins, tokens, listed } = await authorized(`/wallets/${walletId}/balances?chain=${chainId}`, BALANCE_TIMEOUT)
    rememberTokens(listed)
    return {
        coins: Object.fromEntries(Object.entries(coins).map(([symbol, amount]) => [symbol, BigInt(amount)])),
        tokens: (tokens ?? []).map((token) => ({ ...token, amount: BigInt(token.amount) })),
    }
}

export function getPrices(asset, range) {
    return authorized(`/prices/${asset}/${range}`)
}

export function getLivePrices() {
    return authorized('/prices/all/live')
}

export async function getQuote(walletId, chainId, asset, recipient, amount) {
    const quote = await authorized(`/wallets/${walletId}/quote`, {
        ...PAYMENT_TIMEOUT,
        method: 'POST',
        body: { chainId, asset, recipient, amount: `0x${amount.toString(16)}` },
    })
    return { nonce: Number(quote.nonce), gasPrice: BigInt(quote.gasPrice), gas: BigInt(quote.gas) }
}

export function getOtherQuote(walletId, chainId, asset, recipient, amount) {
    return authorized(`/wallets/${walletId}/quote`, {
        ...PAYMENT_TIMEOUT,
        method: 'POST',
        body: { chainId, asset, recipient, amount: amount.toString() },
    })
}

export function getSwapNetworks() {
    return authorized('/swaps/networks')
}

export function askSwap(walletId, step, body) {
    return authorized(`/wallets/${walletId}/swap/${step}`, { ...PAYMENT_TIMEOUT, method: 'POST', body })
}

export function getTokenPrices(ids) {
    return authorized('/prices/tokens', { method: 'POST', body: { ids } })
}

export async function searchTokens(text) {
    const { tokens } = await authorized(`/tokens${queryOf({ q: text })}`)
    rememberTokens(tokens)
    return tokens
}

export function getTokenLogo(id) {
    return authorized(`/tokens/logo${queryOf({ id })}`)
}

export function removeToken(walletId, chainId, contract) {
    return authorized(`/wallets/${walletId}/tokens${queryOf({ chain: chainId, contract })}`, { method: 'DELETE' })
}

export function getMarks(walletId) {
    return authorized(`/wallets/${walletId}/marks`)
}

export function setMark(walletId, asset, mark) {
    return authorized(`/wallets/${walletId}/marks`, { method: 'POST', body: { asset, mark } })
}

export function addToken(walletId, chainId, contract) {
    return authorized(`/wallets/${walletId}/tokens`, { method: 'POST', body: { chainId, contract } })
}

export function saveAddresses(walletId, addresses) {
    return authorized(`/wallets/${walletId}/addresses`, { method: 'POST', body: { addresses } })
}

export async function getFee(walletId, recipient) {
    const fee = await authorized(`/wallets/${walletId}/fee`, { ...PAYMENT_TIMEOUT, method: 'POST', body: { recipient } })
    return fee.ready ? { ...fee, networkFee: BigInt(fee.networkFee), serviceFee: BigInt(fee.serviceFee) } : fee
}

export async function getSwapFee(walletId) {
    const fee = await authorized(`/wallets/${walletId}/fee`, { ...PAYMENT_TIMEOUT, method: 'POST', body: { use: 'swap' } })
    return fee.ready ? { ...fee, networkFee: BigInt(fee.networkFee) } : fee
}

export function sendGaslessSwap(walletId, swap) {
    return authorized(`/wallets/${walletId}/gasless-swap`, { ...PAYMENT_TIMEOUT, method: 'POST', body: swap })
}

export function sendGasless(walletId, transfer) {
    return authorized(`/wallets/${walletId}/gasless`, { ...PAYMENT_TIMEOUT, method: 'POST', body: transfer })
}

function queryOf(values) {
    const query = new URLSearchParams(Object.entries(values).filter(([, value]) => value))
    return query.size > 0 ? `?${query}` : ''
}

export async function getActivity(walletId, filter = {}) {
    const page = await authorized(`/wallets/${walletId}/transfers${queryOf(filter)}`)
    rememberTokens(page.listed)
    return page
}

export async function getTransfer(walletId, hash) {
    const { items, seen } = await authorized(`/wallets/${walletId}/transfers${queryOf({ hash })}`, PAYMENT_TIMEOUT)
    return { item: items[0] ?? null, seen }
}

export function getSummary(walletId, { from, to, asset }) {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    return authorized(`/wallets/${walletId}/summary${queryOf({ from, to, asset, tz })}`)
}

export function sendTransfer(walletId, transfer) {
    return authorized(`/wallets/${walletId}/transfers`, { ...PAYMENT_TIMEOUT, method: 'POST', body: transfer })
}
