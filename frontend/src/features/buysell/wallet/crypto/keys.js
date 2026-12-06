import { validateMnemonic } from '@scure/bip39'
import { english, generateMnemonic, mnemonicToAccount } from 'viem/accounts'
import { sha256, stringToHex } from 'viem'
import { getWalletProtection, updateWallet } from '../api/wallets'
import { createKeyring, lockPhrase, openPhrase, unlockMasterKey } from './lock'

export function newPhrase() {
    return generateMnemonic(english)
}

export function readPhrase(text) {
    const words = text.split(/12 words:/i).at(-1).normalize('NFKD').toLowerCase().match(/[a-z]+/g) ?? []
    const phrase = words.join(' ')
    return words.length === 12 && validateMnemonic(phrase, english) ? phrase : null
}

export function phraseAddress(phrase) {
    return mnemonicToAccount(phrase).address
}

export async function unlockPhrase(wallet, keyring, password) {
    const protection = await getWalletProtection(wallet.id)
    const lockedPhrase = protection.lockedPhrase
    const masterKey = await unlockMasterKey(protection.keyring ?? keyring, password)
    try {
        const phrase = openPhrase(masterKey, lockedPhrase, wallet.address)
        if (phraseAddress(phrase) !== wallet.address) throw new Error('This wallet does not match its address')
        return phrase
    } finally {
        masterKey.fill(0)
    }
}

export async function changeWalletPassword(wallet, password, nextPassword) {
    const protection = await getWalletProtection(wallet.id)
    const masterKey = await unlockMasterKey(protection.keyring, password)
    let fresh = null
    try {
        const phrase = openPhrase(masterKey, protection.lockedPhrase, wallet.address)
        if (phraseAddress(phrase) !== wallet.address) throw new Error('This wallet does not match its address')
        fresh = await createKeyring(nextPassword)
        const body = { keyring: fresh.keyring, lockedPhrase: lockPhrase(fresh.masterKey, phrase, wallet.address), expectedLockedPhrase: protection.lockedPhrase, expectedKeyring: protection.legacy ? null : protection.keyring }
        const message = ['Civenth wallet password rotation v1', wallet.id, wallet.address.toLowerCase(), body.expectedLockedPhrase, body.lockedPhrase, body.keyring.kdf.salt, body.keyring.lockedKey, body.expectedKeyring?.kdf.salt ?? '', body.expectedKeyring?.lockedKey ?? ''].join('\n')
        const account = mnemonicToAccount(phrase)
        body.publicKey = account.publicKey
        body.signature = await account.sign({ hash: sha256(stringToHex(message)) })
        return await updateWallet(wallet.id, body)
    } finally {
        masterKey.fill(0)
        fresh?.masterKey.fill(0)
    }
}
