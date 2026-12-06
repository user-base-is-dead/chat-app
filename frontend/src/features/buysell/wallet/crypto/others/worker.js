import initWasm from '@trustwallet/wallet-core/dist/lib/wallet-core.js'
import proto from '@trustwallet/wallet-core/dist/generated/core_proto.js'
import wasmFile from '@trustwallet/wallet-core/dist/lib/wallet-core.wasm?url'
import { blake2b } from '@noble/hashes/blake2.js'
import { sha256, sha512, sha512_256 } from '@noble/hashes/sha2.js'
import { sha3_256 } from '@noble/hashes/sha3.js'
import { base32nopad, base58, base64, hex } from '@scure/base'
import { mainForm, readTon, testForm, tonText } from './addressForms'

const { TW } = proto
const realFetch = self.fetch.bind(self)
self.fetch = (url, options) => realFetch(String(url).endsWith('wallet-core.wasm') ? wasmFile : url, options)

const coinTypes = { BTC: 'bitcoin', LTC: 'litecoin', DOGE: 'dogecoin', TRX: 'tron', SOL: 'solana', TON: 'ton', XRP: 'xrp' }

function typeOf(core, network) {
    return core.CoinType[network.core || coinTypes[network.native]]
}

function keyFor(core, wallet, network) {
    const type = typeOf(core, network)
    return network.native === 'BTC' && network.testnet
        ? wallet.getKeyDerivation(type, core.Derivation.bitcoinTestnet)
        : wallet.getKeyForCoin(type)
}

function addressFor(core, wallet, network) {
    const type = typeOf(core, network)
    if (network.kind === 'utxo' && network.testnet) {
        const key = keyFor(core, wallet, network)
        const address = core.AnyAddress.createWithPublicKey(key.getPublicKeySecp256k1(true), type).description()
        key.delete()
        return testForm(address, network)
    }
    const address = wallet.getAddressForCoin(type)
    return network.kind === 'ton' ? tonText(readTon(address).body, false, network.testnet) : address
}

function isValid(core, address, network) {
    if (network.kind === 'ton') {
        const read = readTon(address)
        return Boolean(read) && read.testnet === network.testnet
    }
    if (network.kind === 'near') return /^[0-9a-f]{64}$/.test(address) || (/^[a-z0-9]+([._-][a-z0-9]+)*$/.test(address) && address.length <= 64 && address.includes('.'))
    const form = mainForm(address, network)
    return Boolean(form) && core.AnyAddress.isValid(form, typeOf(core, network))
}

function safe(value) {
    const number = Number(value)
    if (!Number.isSafeInteger(number) || number < 0) throw new Error('This amount is too large')
    return number
}

function bytesOf(value) {
    const text = BigInt(value).toString(16)
    return hex.decode(text.length % 2 ? `0${text}` : text)
}

function finish(output) {
    if (output.error) throw new Error('This transfer could not be signed')
    return output
}

function utxoInput(core, order, key) {
    const { network, from, utxos, feeRate, recipient, amount, all } = order
    const type = typeOf(core, network)
    const own = mainForm(from, network)
    const replay = network.native === 'BCH'
    const script = core.BitcoinScript.lockScriptForAddress(own, type).data()
    return TW.Bitcoin.Proto.SigningInput.create({
        hashType: replay ? 0x41 : 1,
        amount: all ? utxos.reduce((sum, item) => sum + safe(item.amount), 0) : safe(amount),
        byteFee: safe(feeRate),
        toAddress: mainForm(recipient, network),
        changeAddress: own,
        coinType: type.value,
        useMaxAmount: all,
        privateKey: key ? [key] : [],
        utxo: utxos.map((item) => ({
            outPoint: { hash: hex.decode(item.hash).reverse(), index: item.index, sequence: 4294967293 },
            script,
            amount: safe(item.amount),
        })),
    })
}

function plan(core, order) {
    const input = TW.Bitcoin.Proto.SigningInput.encode(utxoInput(core, order, null)).finish()
    const result = TW.Bitcoin.Proto.TransactionPlan.decode(core.AnySigner.plan(input, typeOf(core, order.network)))
    if (result.error) return { amount: '0', fee: '0' }
    return { amount: String(result.amount), fee: String(result.fee) }
}

function signUtxo(core, order, key) {
    const type = typeOf(core, order.network)
    const input = TW.Bitcoin.Proto.SigningInput.encode(utxoInput(core, order, key)).finish()
    const output = finish(TW.Bitcoin.Proto.SigningOutput.decode(core.AnySigner.sign(input, type)))
    return { raw: hex.encode(output.encoded), hash: output.transactionId }
}

function signTron(core, order, key) {
    const { block, contract, from, recipient, amount, feeLimit, memo } = order
    const now = Date.now()
    const part = contract
        ? { transferTrc20Contract: { ownerAddress: from, contractAddress: contract, toAddress: recipient, amount: bytesOf(amount) } }
        : { transfer: { ownerAddress: from, toAddress: recipient, amount: safe(amount) } }
    const input = TW.Tron.Proto.SigningInput.encode(TW.Tron.Proto.SigningInput.create({
        privateKey: key,
        transaction: {
            timestamp: now,
            expiration: now + 5 * 60 * 1000,
            feeLimit: contract ? safe(feeLimit) : 0,
            memo: memo ?? '',
            blockHeader: {
                timestamp: safe(block.timestamp),
                txTrieRoot: hex.decode(block.txTrieRoot),
                parentHash: hex.decode(block.parentHash),
                number: safe(block.number),
                witnessAddress: hex.decode(block.witnessAddress),
                version: block.version,
            },
            ...part,
        },
    })).finish()
    const output = finish(TW.Tron.Proto.SigningOutput.decode(core.AnySigner.sign(input, core.CoinType.tron)))
    return { raw: output.json, hash: hex.encode(output.id) }
}

function tokenAddress(core, owner, mint) {
    return core.SolanaAddress.createWithString(owner).defaultTokenAddress(mint)
}

function signSolana(core, order, key) {
    const { blockhash, contract, decimals, recipient, amount, senderAccount, tokenAccounts } = order
    const base = {
        privateKey: key,
        recentBlockhash: blockhash,
        priorityFeePrice: { price: 10000 },
        priorityFeeLimit: { limit: 100000 },
    }
    let part = { transferTransaction: { recipient, value: safe(amount) } }
    if (contract) {
        const recipientTokenAddress = tokenAddress(core, recipient, contract)
        const transfer = { tokenMintAddress: contract, senderTokenAddress: senderAccount, recipientTokenAddress, amount: safe(amount), decimals }
        part = tokenAccounts.includes(recipientTokenAddress)
            ? { tokenTransferTransaction: transfer }
            : { createAndTransferTokenTransaction: { ...transfer, recipientMainAddress: recipient } }
    }
    const input = TW.Solana.Proto.SigningInput.encode(TW.Solana.Proto.SigningInput.create({ ...base, ...part })).finish()
    const output = finish(TW.Solana.Proto.SigningOutput.decode(core.AnySigner.sign(input, core.CoinType.solana)))
    const bytes = base58.decode(output.encoded)
    return { raw: output.encoded, hash: base58.encode(bytes.slice(1, 65)) }
}

function signRipple(core, order, key) {
    const { from, fee, sequence, lastLedger, amount, recipient, memo } = order
    const input = TW.Ripple.Proto.SigningInput.encode(TW.Ripple.Proto.SigningInput.create({
        privateKey: key,
        account: from,
        fee: safe(fee),
        sequence,
        lastLedgerSequence: lastLedger,
        opPayment: { amount: safe(amount), destination: recipient, ...(memo === '' ? {} : { destinationTag: safe(memo) }) },
    })).finish()
    const output = finish(TW.Ripple.Proto.SigningOutput.decode(core.AnySigner.sign(input, core.CoinType.xrp)))
    const hash = sha512(Uint8Array.from([0x54, 0x58, 0x4e, 0x00, ...output.encoded])).slice(0, 32)
    return { raw: hex.encode(output.encoded).toUpperCase(), hash: hex.encode(hash).toUpperCase() }
}

function signTon(core, order, key) {
    const { from, recipient, active, amount, all, memo, seqno, jettonWallet, attached } = order
    const own = readTon(from)
    const target = readTon(recipient)
    const home = tonText(own.body, true, false)
    const message = jettonWallet
        ? {
            dest: tonText(readTon(jettonWallet).body, true, false),
            amount: bytesOf(attached),
            mode: 3,
            bounceable: true,
            comment: memo,
            jettonTransfer: { jettonAmount: bytesOf(amount), toOwner: tonText(target.body, true, false), responseAddress: home, forwardAmount: bytesOf(1) },
        }
        : { dest: tonText(target.body, active, false), amount: bytesOf(all ? 0 : amount), mode: all ? 130 : 3, bounceable: active && target.bounceable, comment: memo }
    const input = TW.TheOpenNetwork.Proto.SigningInput.encode(TW.TheOpenNetwork.Proto.SigningInput.create({
        privateKey: key,
        sequenceNumber: seqno,
        expireAt: Math.floor(Date.now() / 1000) + 5 * 60,
        walletVersion: TW.TheOpenNetwork.Proto.WalletVersion.WALLET_V4_R2,
        messages: [message],
    })).finish()
    const output = finish(TW.TheOpenNetwork.Proto.SigningOutput.decode(core.AnySigner.sign(input, core.CoinType.ton)))
    return { raw: output.encoded, hash: base64.encode(output.hash) }
}

function concat(...parts) {
    return Uint8Array.from(parts.flatMap((part) => [...part]))
}

const text = (value) => new TextEncoder().encode(value)

function signCosmos(core, order, key) {
    const { network, from, recipient, amount, fee, gas, accountNumber, sequence, memo } = order
    const type = typeOf(core, network)
    const input = TW.Cosmos.Proto.SigningInput.encode(TW.Cosmos.Proto.SigningInput.create({
        signingMode: TW.Cosmos.Proto.SigningMode.Protobuf,
        accountNumber: safe(accountNumber),
        chainId: network.network,
        sequence: safe(sequence),
        memo,
        mode: TW.Cosmos.Proto.BroadcastMode.SYNC,
        privateKey: key,
        fee: { gas, amounts: [{ denom: network.denom, amount: fee }] },
        messages: [{ sendCoinsMessage: { fromAddress: from, toAddress: recipient, amounts: [{ denom: network.denom, amount }] } }],
    })).finish()
    const output = finish(TW.Cosmos.Proto.SigningOutput.decode(core.AnySigner.sign(input, type)))
    const raw = JSON.parse(output.serialized).tx_bytes
    return { raw, hash: hex.encode(sha256(base64.decode(raw))).toUpperCase() }
}

const passphrases = { true: 'Test SDF Network ; September 2015', false: 'Public Global Stellar Network ; September 2015' }

function signStellar(core, order, key) {
    const { network, from, recipient, amount, fee, sequence, newAccount, memo } = order
    const memoPart = memo === '' ? { memoVoid: {} } : /^\d{1,15}$/.test(memo) ? { memoId: { id: safe(memo) } } : { memoText: { text: memo } }
    const operation = newAccount
        ? { opCreateAccount: { destination: recipient, amount: safe(amount) } }
        : { opPayment: { destination: recipient, amount: safe(amount) } }
    const passphrase = passphrases[network.testnet]
    const input = TW.Stellar.Proto.SigningInput.encode(TW.Stellar.Proto.SigningInput.create({
        passphrase,
        fee: safe(fee),
        sequence,
        account: from,
        privateKey: key,
        timeBounds: Math.floor(Date.now() / 1000) + 5 * 60,
        ...memoPart,
        ...operation,
    })).finish()
    const output = finish(TW.Stellar.Proto.SigningOutput.decode(core.AnySigner.sign(input, core.CoinType.stellar)))
    const bytes = base64.decode(output.signature)
    const kind = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0)
    const body = bytes.slice(4, bytes.length - 76)
    const signed = kind === 0 ? concat([0, 0, 0, 2], [0, 0, 0, 0], body) : concat([0, 0, 0, 2], body)
    return { raw: output.signature, hash: hex.encode(sha256(concat(sha256(text(passphrase)), signed))) }
}

function signAptos(core, order, key) {
    const { from, recipient, amount, sequence, gasPrice, maxGas, chain } = order
    const input = TW.Aptos.Proto.SigningInput.encode(TW.Aptos.Proto.SigningInput.create({
        sender: from,
        sequenceNumber: safe(sequence),
        maxGasAmount: maxGas,
        gasUnitPrice: gasPrice,
        expirationTimestampSecs: Math.floor(Date.now() / 1000) + 2 * 60,
        chainId: chain,
        privateKey: key,
        transfer: { to: recipient, amount: safe(amount) },
    })).finish()
    const output = finish(TW.Aptos.Proto.SigningOutput.decode(core.AnySigner.sign(input, core.CoinType.aptos)))
    return { raw: output.json, hash: `0x${hex.encode(sha3_256(concat(sha3_256(text('APTOS::Transaction')), [0], output.encoded)))}` }
}

function signSui(core, order, key) {
    const { from, recipient, amount, all, coins, gasPrice, budget } = order
    const inputCoins = coins.map((coin) => ({ objectId: coin.id, version: safe(coin.version), objectDigest: coin.digest }))
    const part = all ? { payAllSui: { inputCoins, recipient } } : { paySui: { inputCoins, recipients: [recipient], amounts: [safe(amount)] } }
    const input = TW.Sui.Proto.SigningInput.encode(TW.Sui.Proto.SigningInput.create({
        privateKey: key,
        signer: from,
        gasBudget: safe(budget),
        referenceGasPrice: safe(gasPrice),
        ...part,
    })).finish()
    const output = finish(TW.Sui.Proto.SigningOutput.decode(core.AnySigner.sign(input, core.CoinType.sui)))
    const digest = blake2b(concat(text('TransactionData::'), base64.decode(output.unsignedTx)), { dkLen: 32 })
    return { raw: `${output.unsignedTx}|${output.signature}`, hash: base58.encode(digest) }
}

function signNear(core, order, key) {
    const { from, recipient, amount, keys, blockHash } = order
    const publicKey = `ed25519:${base58.encode(hex.decode(from))}`
    const access = keys.find((item) => item.publicKey === publicKey)
    if (!access) throw new Error('This wallet does not match its address')
    const deposit = new Uint8Array(16)
    let left = BigInt(amount)
    for (let i = 0; i < 16; i += 1) {
        deposit[i] = Number(left & 255n)
        left >>= 8n
    }
    const nonce = BigInt(access.nonce) + 1n
    if (nonce > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('This transfer could not be signed')
    const input = TW.NEAR.Proto.SigningInput.encode(TW.NEAR.Proto.SigningInput.create({
        signerId: from,
        nonce: Number(nonce),
        receiverId: recipient,
        blockHash: base58.decode(blockHash),
        actions: [{ transfer: { deposit } }],
        privateKey: key,
    })).finish()
    const output = finish(TW.NEAR.Proto.SigningOutput.decode(core.AnySigner.sign(input, core.CoinType.near)))
    return { raw: base64.encode(output.signedTransaction), hash: base58.encode(output.hash) }
}

function signAlgorand(core, order, key) {
    const { recipient, amount, round, genesisId, genesisHash, fee } = order
    const input = TW.Algorand.Proto.SigningInput.encode(TW.Algorand.Proto.SigningInput.create({
        genesisId,
        genesisHash: base64.decode(genesisHash),
        privateKey: key,
        firstRound: round,
        lastRound: round + 500,
        fee: safe(fee),
        transfer: { toAddress: recipient, amount: safe(amount) },
    })).finish()
    const output = finish(TW.Algorand.Proto.SigningOutput.decode(core.AnySigner.sign(input, core.CoinType.algorand)))
    const unsigned = output.encoded.slice(75)
    return { raw: hex.encode(output.encoded), hash: base32nopad.encode(sha512_256(concat(text('TX'), unsigned))) }
}

const signers = { cosmos: signCosmos, stellar: signStellar, aptos: signAptos, sui: signSui, near: signNear, algorand: signAlgorand, utxo: signUtxo, tron: signTron, solana: signSolana, ripple: signRipple, ton: signTon }

function withWallet(core, phrase, run) {
    const wallet = core.HDWallet.createWithMnemonic(phrase, '')
    try {
        return run(wallet)
    } finally {
        wallet.delete()
    }
}

const actions = {
    addresses: (core, { phrase, networks }) => withWallet(core, phrase, (wallet) => Object.fromEntries(
        networks.map((network) => [network.chainId, addressFor(core, wallet, network)]),
    )),
    valid: (core, { address, network }) => isValid(core, address, network),
    tokenAddress: (core, { owner, mint }) => tokenAddress(core, owner, mint),
    plan: (core, { order }) => plan(core, order),
    sign: (core, { phrase, order }) => withWallet(core, phrase, (wallet) => {
        if (addressFor(core, wallet, order.network) !== order.from) throw new Error('This wallet does not match its address')
        const key = keyFor(core, wallet, order.network)
        const bytes = key.data()
        try {
            return signers[order.network.kind](core, order, bytes)
        } finally {
            bytes.fill(0)
            key.delete()
        }
    }),
}

const ready = initWasm()

self.onmessage = async ({ data }) => {
    try {
        const core = await ready
        self.postMessage({ result: actions[data.action](core, data) })
    } catch (error) {
        self.postMessage({ error: error instanceof Error ? error.message : 'This transfer could not be signed' })
    }
}
