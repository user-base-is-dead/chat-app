import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { prepareGasless } from './crypto/gasless'
import { prepareOther } from './crypto/others/transfer'
import { isOld } from './crypto/submission'
import { prepareTransfer } from './crypto/transfer'

const WAIT = 500
const REFRESH = 30000

function settle(promise) {
    return promise.then((prepared) => ({ prepared }), (error) => ({ error }))
}

export function feeChoices(network, symbol) {
    return symbol === 'USDT' && (network.chainId === 56 || network.chainId === 97)
}

export function useSendFee(order, ready) {
    const [result, setResult] = useState({ key: '', native: null, gasless: null })
    const latest = useRef(order)
    const { wallet, network, symbol, coins, recipient, amount, all, memo } = order ?? {}
    const choices = Boolean(network) && feeChoices(network, symbol)
    const key = ready && network
        ? [wallet.id, network.chainId, symbol, recipient, String(amount), all, memo, String(coins?.[symbol]), String(coins?.[network.native])].join('|')
        : ''

    useLayoutEffect(() => {
        latest.current = order
    })

    useEffect(() => {
        if (!key) return
        let active = true
        let timer = null
        const run = async () => {
            if (document.visibilityState === 'visible') {
                const current = latest.current
                const prepare = current.network.kind === 'evm' ? prepareTransfer : prepareOther
                const [native, gasless] = await Promise.all([
                    settle(prepare(current)),
                    choices ? settle(prepareGasless(current)) : null,
                ])
                if (active) setResult({ key, native, gasless })
            }
            if (active) timer = setTimeout(run, REFRESH)
        }
        timer = setTimeout(run, WAIT)
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [key, choices])

    const known = Boolean(key) && result.key === key
    const fresh = (option) => (option?.prepared && !isOld(option.prepared) ? option.prepared : null)
    return {
        shown: Boolean(key),
        checking: Boolean(key) && !known,
        choices,
        native: known ? result.native : null,
        gasless: known ? result.gasless : null,
        take: (mode) => (known ? fresh(mode === 'usdt' ? result.gasless : result.native) : null),
    }
}
