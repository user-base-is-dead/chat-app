import { validateMnemonic } from '@scure/bip39'
import { english, generateMnemonic, mnemonicToAccount } from 'viem/accounts'
import { getLockedPhrase } from '../api/wallets'
import { openPhrase, unlockMasterKey } from './lock'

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
    const lockedPhrase = await getLockedPhrase(wallet.id)
    const masterKey = await unlockMasterKey(keyring, password)
    try {
        const phrase = openPhrase(masterKey, lockedPhrase, wallet.address)
        if (phraseAddress(phrase) !== wallet.address) throw new Error('This wallet does not match its address')
        return phrase
    } finally {
        masterKey.fill(0)
    }
}
