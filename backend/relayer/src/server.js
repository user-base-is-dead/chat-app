import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { getAddress } from 'viem'
import { feeAddress, feeStatus, sendOperation } from './feeWallet.js'
import { client, network } from './network.js'
import { buildOperation, buildSwapOperation, checkOperation, Refused } from './operation.js'
import { accessKey, sentHash } from './store.js'

const PORT = Number(process.env.RELAYER_PORT ?? 8090)
const MAX_BODY = 65536
const key = Buffer.from(accessKey())
const collector = getAddress(process.env.CIVENTH_FEE_COLLECTOR ?? feeAddress)

function allowed(request) {
    const given = Buffer.from(request.headers['x-relayer-key'] ?? '')
    return given.length === key.length && timingSafeEqual(given, key)
}

async function readBody(request) {
    let text = ''
    for await (const chunk of request) {
        text += chunk
        if (text.length > MAX_BODY) throw new Refused('invalid', 'Request is too large')
    }
    try {
        return JSON.parse(text)
    } catch {
        throw new Refused('invalid', 'Request is not valid')
    }
}

const running = new Map()

async function isKnown(hash) {
    try {
        return Boolean(await client.getTransaction({ hash }))
    } catch (error) {
        if (error.name === 'TransactionNotFoundError') return false
        throw error
    }
}

async function send(body, build = buildOperation) {
    const built = build(body, collector)
    const known = sentHash(built.hash)
    if (known && await isKnown(known)) return { hash: known }
    if (!running.has(built.hash)) {
        const task = checkOperation(body, built, feeAddress)
            .then((call) => sendOperation(built.hash, call))
            .finally(() => running.delete(built.hash))
        running.set(built.hash, task)
    }
    return { hash: await running.get(built.hash) }
}

async function route(request) {
    const { pathname } = new URL(request.url, 'http://relayer')
    if (request.method === 'GET' && pathname === '/status') {
        const { balance, ready } = await feeStatus()
        return { chainId: network.chainId, address: feeAddress, collector, balance: balance.toString(), ready }
    }
    if (request.method === 'GET' && pathname.startsWith('/sent/')) return { hash: sentHash(pathname.slice(6)) }
    if (request.method === 'POST' && pathname === '/send') return send(await readBody(request))
    if (request.method === 'POST' && pathname === '/swap') return send(await readBody(request), buildSwapOperation)
    return null
}

const server = createServer(async (request, response) => {
    const reply = (status, body) => {
        response.writeHead(status, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify(body))
    }
    if (!allowed(request)) return reply(401, { code: 'unauthorized' })
    try {
        const body = await route(request)
        reply(body ? 200 : 404, body ?? { code: 'not_found' })
    } catch (error) {
        if (error instanceof Refused) return reply(409, { code: error.code, message: error.message })
        console.error('relayer error', error.shortMessage ?? error.message)
        reply(502, { code: 'unknown' })
    }
})

server.listen(PORT, '127.0.0.1', () => {
    console.log(`Relayer on 127.0.0.1:${PORT}, ${network.name}`)
    console.log(`Fee wallet ${feeAddress}, fees go to ${collector}`)
})
