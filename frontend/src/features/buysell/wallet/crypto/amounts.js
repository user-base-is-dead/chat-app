import { formatUnits, parseUnits } from 'viem'

const SHOWN_DECIMALS = 6

export function parseAmount(text, decimals) {
    const clean = text.trim()
    const match = clean.match(/^(\d{0,30})(?:\.(\d*))?$/)
    if (!match || (!match[1] && !match[2]) || (match[2]?.length ?? 0) > decimals) return null
    const amount = parseUnits(clean.startsWith('.') ? `0${clean}` : clean.replace(/\.$/, ''), decimals)
    return amount > 0n ? amount : null
}

export function fullAmount(amount, decimals) {
    const [whole, fraction = ''] = formatUnits(amount, decimals).split('.')
    return decimals ? `${whole}.${fraction.padEnd(decimals, '0')}` : whole
}

export function toNumber(amount, decimals) {
    return Number(formatUnits(amount, decimals))
}

export function shortAmount(amount, decimals) {
    const [whole, part = ''] = formatUnits(amount, decimals).split('.')
    const shown = part.slice(0, SHOWN_DECIMALS).replace(/0+$/, '')
    if (amount > 0n && whole === '0' && !shown) return '<0.000001'
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    return shown ? `${grouped}.${shown}` : grouped
}

export function shortNumber(value) {
    if (value > 0 && value < 0.000001) return '<0.000001'
    return value.toLocaleString('en-US', { maximumFractionDigits: SHOWN_DECIMALS })
}

export function dollars(value) {
    if (value > 0 && value < 0.01) return '<$0.01'
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

export function dollarsOrDash(value) {
    return value === null || value === undefined ? '–' : dollars(value)
}

export function priceText(price) {
    if (!price) return '–'
    if (price >= 100) return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    if (price >= 1.1) return `$${price.toFixed(4)}`
    if (price >= 0.9) return `$${price.toFixed(5)}`
    return `$${price.toLocaleString('en-US', { maximumSignificantDigits: 5, maximumFractionDigits: 18 })}`
}

export function percentText(percent) {
    const size = Math.abs(percent)
    return `${size.toFixed(size < 0.1 ? 3 : 2)}%`
}

export function shortAddress(address) {
    return `${address.slice(0, 8)}…${address.slice(-6)}`
}
