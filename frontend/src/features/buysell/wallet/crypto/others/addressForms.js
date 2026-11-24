import { sha256 } from '@noble/hashes/sha2.js'
import { base64urlnopad, bech32, bech32m, createBase58check, hex } from '@scure/base'

const base58check = createBase58check(sha256)
const TON_TEST = 0x80
const TON_BOUNCE = 0x11

const utxoForms = {
    BTC: { mainPrefix: 'bc', testPrefix: 'tb', versions: { 0x6f: 0x00, 0xc4: 0x05 } },
    LTC: { mainPrefix: 'ltc', testPrefix: 'tltc', versions: { 0x6f: 0x30, 0x3a: 0x32, 0xc4: 0x32 } },
}

function swapPrefix(address, from, to) {
    for (const code of [bech32, bech32m]) {
        try {
            const { prefix, words } = code.decode(address, 120)
            if (prefix === from) return code.encode(to, words, 120)
        } catch {
            continue
        }
    }
    return null
}

export function testForm(address, network) {
    const { mainPrefix, testPrefix } = utxoForms[network.native]
    return swapPrefix(address, mainPrefix, testPrefix)
}

export function mainForm(address, network) {
    if (network.kind !== 'utxo' || !network.testnet) return address
    const { mainPrefix, testPrefix, versions } = utxoForms[network.native]
    const lower = address.toLowerCase()
    if (lower.startsWith(`${testPrefix}1`)) return swapPrefix(lower, testPrefix, mainPrefix)
    try {
        const bytes = base58check.decode(address)
        if (bytes.length !== 21 || versions[bytes[0]] === undefined) return null
        return base58check.encode(Uint8Array.from([versions[bytes[0]], ...bytes.slice(1)]))
    } catch {
        return null
    }
}

function crc16(bytes) {
    let crc = 0
    for (const byte of bytes) {
        crc ^= byte << 8
        for (let bit = 0; bit < 8; bit += 1) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff
    }
    return crc
}

export function readTon(address) {
    try {
        const bytes = base64urlnopad.decode(address.replace(/\+/g, '-').replace(/\//g, '_'))
        if (bytes.length !== 36 || crc16(bytes.slice(0, 34)) !== (bytes[34] << 8 | bytes[35])) return null
        const testnet = Boolean(bytes[0] & TON_TEST)
        const bounceable = (bytes[0] & ~TON_TEST) === TON_BOUNCE
        const chain = bytes[1] === 255 ? -1 : bytes[1]
        return { testnet, bounceable, raw: `${chain}:${hex.encode(bytes.slice(2, 34))}`, body: bytes.slice(1, 34) }
    } catch {
        return null
    }
}

export function tonText(body, bounceable, testnet) {
    const head = Uint8Array.from([(bounceable ? TON_BOUNCE : 0x51) | (testnet ? TON_TEST : 0), ...body])
    const crc = crc16(head)
    return base64urlnopad.encode(Uint8Array.from([...head, crc >> 8, crc & 255]))
}

export function sameAddress(a, b, network) {
    if (!a || !b) return false
    if (network.kind === 'evm') return a.toLowerCase() === b.toLowerCase()
    if (network.kind === 'ton') return readTon(a)?.raw === readTon(b)?.raw && Boolean(readTon(a))
    return a === b
}
