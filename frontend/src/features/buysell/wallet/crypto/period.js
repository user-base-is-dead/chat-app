export const monthNames = Array.from({ length: 12 }, (_, month) => new Date(2024, month, 1).toLocaleDateString([], { month: 'short' }))

export function thisMonth() {
    const now = new Date()
    return { kind: 'month', year: now.getFullYear(), month: now.getMonth() }
}

function dayStart(text) {
    const [year, month, day] = text.split('-').map(Number)
    return new Date(year, month - 1, day)
}

export function dayText(date) {
    const pad = (value) => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function periodBounds(period) {
    if (period.kind === 'month') {
        return { from: new Date(period.year, period.month, 1).getTime(), to: new Date(period.year, period.month + 1, 1).getTime() - 1 }
    }
    if (period.kind === 'year') {
        return { from: new Date(period.year, 0, 1).getTime(), to: new Date(period.year + 1, 0, 1).getTime() - 1 }
    }
    if (period.kind === 'dates') {
        const end = dayStart(period.to)
        end.setDate(end.getDate() + 1)
        return { from: dayStart(period.from).getTime(), to: end.getTime() - 1 }
    }
    return { from: 0, to: 0 }
}

export function periodLabel(period) {
    const format = (text) => dayStart(text).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
    if (period.kind === 'month') return new Date(period.year, period.month, 1).toLocaleDateString([], { month: 'long', year: 'numeric' })
    if (period.kind === 'year') return `Year ${period.year}`
    if (period.kind === 'dates') return period.from === period.to ? format(period.from) : `${format(period.from)} – ${format(period.to)}`
    return 'All time'
}

export function stepPeriod(period, step) {
    if (period.kind === 'month') {
        const date = new Date(period.year, period.month + step, 1)
        return { kind: 'month', year: date.getFullYear(), month: date.getMonth() }
    }
    if (period.kind === 'year') return { kind: 'year', year: period.year + step }
    return null
}

export function isFuture(period) {
    return period !== null && periodBounds(period).from > Date.now()
}

export function monthKey(at) {
    return dayText(new Date(at)).slice(0, 7)
}

export function monthLabel(key) {
    const [year, month] = key.split('-').map(Number)
    return periodLabel({ kind: 'month', year, month: month - 1 })
}
