import { appColors } from './chroma'

const KEY = 'theme'
const GUEST_KEY = 'theme.guest'
const ACCOUNT_KEY = 'theme.account'
const COLOR_KEY = 'color'
const DEFAULT_CHOICE = 'system'
const choices = ['system', 'dark', 'light']
const DEFAULT_COLOR = 'default'
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

let account = null

function read(key) {
    try {
        return localStorage.getItem(key)
    } catch {
        return null
    }
}

function write(key, value) {
    try {
        localStorage.setItem(key, value)
    } catch {
        return
    }
}

function accountKey() {
    return `${KEY}.user.${account}`
}

export function getThemeChoice() {
    const saved = account ? [read(accountKey()), read(KEY), read(GUEST_KEY)] : [read(GUEST_KEY)]
    return saved.find((choice) => choices.includes(choice)) ?? DEFAULT_CHOICE
}

function applyTheme(choice) {
    const dark = choice === 'dark' || (choice === 'system' && darkQuery.matches)
    const root = document.documentElement
    const theme = dark ? 'dark' : 'light'
    if (root.dataset.theme === theme) return
    root.dataset.switchingTheme = ''
    root.dataset.theme = theme
    getComputedStyle(document.body).backgroundColor
    delete root.dataset.switchingTheme
}

export function setThemeChoice(choice) {
    applyTheme(choice)
    write(account ? accountKey() : GUEST_KEY, choice)
}

export function showAccountTheme(userId) {
    account = userId ?? null
    if (account) write(ACCOUNT_KEY, account)
    applyTheme(getThemeChoice())
}

export function getColorChoice() {
    try {
        const saved = localStorage.getItem(COLOR_KEY)
        return appColors.some((item) => item.id === saved) ? saved : DEFAULT_COLOR
    } catch {
        return DEFAULT_COLOR
    }
}

function applyColor(choice) {
    const { value } = appColors.find((item) => item.id === choice)
    document.documentElement.style.setProperty('--chroma', value)
    document.documentElement.dataset.color = choice
}

export function setColorChoice(choice) {
    applyColor(choice)
    try {
        localStorage.setItem(COLOR_KEY, choice)
    } catch {
        return
    }
}

export function initTheme(signedIn = false) {
    account = signedIn ? read(ACCOUNT_KEY) : null
    applyTheme(getThemeChoice())
    applyColor(getColorChoice())
    darkQuery.addEventListener('change', () => {
        if (getThemeChoice() === 'system') applyTheme('system')
    })
}
