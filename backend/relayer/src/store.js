import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generatePrivateKey } from 'viem/accounts'
import { network } from './network.js'

const folder = process.env.RELAYER_DATA ?? join(import.meta.dirname, '..', 'data')
const journalFile = join(folder, 'journal.jsonl')

function readOrCreate(name, create) {
    mkdirSync(folder, { recursive: true })
    const file = join(folder, name)
    if (!existsSync(file)) writeFileSync(file, create(), { mode: 0o600 })
    return readFileSync(file, 'utf8').trim()
}

export function feeKey() {
    if (process.env.CIVENTH_FEE_KEY) return process.env.CIVENTH_FEE_KEY
    if (network.chainId !== 97) throw new Error('CIVENTH_FEE_KEY is required on mainnet')
    return readOrCreate('testnet-fee-key.txt', generatePrivateKey)
}

export function accessKey() {
    return readOrCreate('access.txt', () => randomBytes(32).toString('hex'))
}

function readJournal() {
    if (!existsSync(journalFile)) return new Map()
    const lines = readFileSync(journalFile, 'utf8').split('\n').filter(Boolean)
    return new Map(lines.map((line) => JSON.parse(line)).map(({ op, hash }) => [op, hash]))
}

const sent = readJournal()

export function sentHash(op) {
    return sent.get(op) ?? null
}

export function rememberSent(op, hash) {
    appendFileSync(journalFile, `${JSON.stringify({ op, hash })}\n`)
    sent.set(op, hash)
}
