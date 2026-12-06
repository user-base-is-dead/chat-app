const MAX_AGE = 120000
const ATTEMPTS = 6

function paymentOf(target) {
    if (!target || !Number.isFinite(target.at) || target.at > Date.now() + 5000 || Date.now() - target.at > MAX_AGE) {
        throw new Error('The payment fee has expired. Go back to Send to get the current fee.')
    }
    if (target.required !== undefined) {
        if (!/^\d{1,80}$/.test(target.required) || BigInt(target.required) <= 0n) throw new Error('Go back to Send to check the current payment fee.')
        return BigInt(target.required)
    }
    if (!/^\d{1,80}$/.test(target.fee) || !/^\d{1,80}$/.test(target.value) || BigInt(target.fee) <= 0n) {
        throw new Error('Go back to Send to check the current payment fee.')
    }
    return BigInt(target.fee) + BigInt(target.value)
}

function neededFor(target, fees, nativeHave) {
    if (typeof nativeHave !== 'bigint' || nativeHave < 0n) throw new Error('Refresh the wallet to load its current native balance.')
    if (typeof fees?.total !== 'bigint' || fees.total < 0n) throw new Error('Could not calculate the swap network fee.')
    const needed = paymentOf(target) + fees.total - nativeHave
    return needed > 0n ? needed : 0n
}

export function checkGasCoverage({ target, fees, nativeHave, quote }) {
    const needed = neededFor(target, fees, nativeHave)
    if (nativeHave >= paymentOf(target)) throw new Error('This wallet already has enough native coins for the payment. Go back to Send to check again.')
    if (nativeHave < fees.total) throw new Error('Not enough native coins for the swap’s upfront gas fee.')
    if (typeof quote?.least !== 'bigint' || quote.least < needed) {
        throw new Error('The minimum received will not cover this payment’s gas after swap costs. Recalculate the gas amount.')
    }
    return needed
}

export async function findGasAmount({ target, have, nativeHave, decimals, quote, fees, isActive = () => true }) {
    const active = () => {
        if (!isActive()) throw new DOMException('Calculation cancelled', 'AbortError')
        paymentOf(target)
    }
    active()
    if (typeof nativeHave !== 'bigint' || nativeHave < 0n) throw new Error('Refresh the wallet to load its current native balance.')
    if (nativeHave >= paymentOf(target)) throw new Error('This wallet already has enough native coins for the payment. Go back to Send to check again.')
    if (typeof have !== 'bigint' || have <= 0n) throw new Error('Not enough source tokens to swap for gas.')
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new Error('The source token precision is unavailable.')
    const unit = 10n ** BigInt(decimals)
    let amount = have < unit ? have : unit
    let best = null
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
        active()
        if (amount > have) throw new Error('Not enough source tokens to cover the payment gas and swap costs.')
        const current = await quote(amount)
        active()
        if (typeof current?.least !== 'bigint' || current.least <= 0n) throw new Error('This route cannot provide a minimum gas amount.')
        const budget = await fees(amount, current)
        active()
        const needed = neededFor(target, budget, nativeHave)
        if (needed === 0n) throw new Error('This wallet already has enough native coins for the payment. Go back to Send to check again.')
        const covered = current.least >= needed
        if (covered && (!best || amount < best.amount)) best = { amount, quote: current, fees: budget, needed }
        let next = (amount * needed + current.least - 1n) / current.least
        if (covered && next >= amount) return best
        if (next > have) {
            if (amount === have) throw new Error('Not enough source tokens to cover the payment gas and swap costs.')
            next = have
        }
        if (!covered && best && next >= best.amount) return best
        amount = next > amount || covered ? next : amount + 1n
    }
    if (best) return best
    throw new Error('Could not calculate enough minimum gas within this route. Recalculate or choose another route.')
}
