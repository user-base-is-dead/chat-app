import { scryptAsync } from '@noble/hashes/scrypt.js'
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { bytesToHex, concatBytes, hexToBytes, randomBytes, utf8ToBytes, bytesToUtf8 } from '@noble/ciphers/utils.js'

const KDF = { name: 'scrypt', N: 131072, r: 8, p: 1 }
const NONCE_SIZE = 24
const KEYRING_LABEL = 'civenth-keyring'

export class WrongPasswordError extends Error {
    constructor() {
        super('Wallet password is wrong')
    }
}

function passwordKey(password, salt) {
    return scryptAsync(utf8ToBytes(password.normalize('NFKC')), hexToBytes(salt), { N: KDF.N, r: KDF.r, p: KDF.p, dkLen: 32 })
}

function seal(key, bytes, label) {
    const nonce = randomBytes(NONCE_SIZE)
    const locked = xchacha20poly1305(key, nonce, utf8ToBytes(label)).encrypt(bytes)
    return bytesToHex(concatBytes(nonce, locked))
}

function open(key, text, label) {
    const bytes = hexToBytes(text)
    return xchacha20poly1305(key, bytes.slice(0, NONCE_SIZE), utf8ToBytes(label)).decrypt(bytes.slice(NONCE_SIZE))
}

function phraseLabel(address) {
    return `civenth-wallet:${address.toLowerCase()}`
}

export async function createKeyring(password) {
    const masterKey = randomBytes(32)
    try {
        return { masterKey, keyring: await wrapMasterKey(masterKey, password) }
    } catch (error) {
        masterKey.fill(0)
        throw error
    }
}

export async function wrapMasterKey(masterKey, password) {
    const salt = bytesToHex(randomBytes(16))
    const key = await passwordKey(password, salt)
    try {
        return { kdf: { ...KDF, salt }, lockedKey: seal(key, masterKey, KEYRING_LABEL) }
    } finally {
        key.fill(0)
    }
}

export async function unlockMasterKey(keyring, password) {
    const key = await passwordKey(password, keyring.kdf.salt)
    try {
        return open(key, keyring.lockedKey, KEYRING_LABEL)
    } catch {
        throw new WrongPasswordError()
    } finally {
        key.fill(0)
    }
}

export function lockPhrase(masterKey, phrase, address) {
    return seal(masterKey, utf8ToBytes(phrase), phraseLabel(address))
}

export function openPhrase(masterKey, lockedPhrase, address) {
    return bytesToUtf8(open(masterKey, lockedPhrase, phraseLabel(address)))
}
