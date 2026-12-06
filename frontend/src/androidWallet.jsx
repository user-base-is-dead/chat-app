import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import './androidWallet.css'
import { getColorChoice, setColorChoice } from './utils/theme'
import { usePullRefresh } from './utils/usePullRefresh'
import Spinner from './components/Spinner/Spinner'
import './App.css'
import { WalletErrorBoundary } from './features/buysell/wallet/pages/WalletLoadError'
import WalletPage from './features/buysell/wallet/pages/WalletPage'

document.documentElement.classList.add('androidWallet')
document.documentElement.style.setProperty('--app-bottom', (Number(window.WalletHost.bottomInset?.()) || 0) + 'px')
document.documentElement.style.setProperty('--app-top', (Number(window.WalletHost.topInset?.()) || 0) + 'px')
setColorChoice(getColorChoice())
let themeTimer
window.walletTheme = (choice, theme) => {
    const root = document.documentElement
    root.dataset.themeChoice = choice
    if (root.dataset.theme !== theme) {
        root.dataset.themeAnimating = ''
        root.dataset.theme = theme
        clearTimeout(themeTimer)
        themeTimer = setTimeout(() => delete root.dataset.themeAnimating, 240)
    }
    window.dispatchEvent(new Event('wallet-theme'))
}
window.walletTheme(window.WalletHost.themeChoice(), window.WalletHost.dark() ? 'dark' : 'light')

try {
    const saved = JSON.parse(window.WalletHost.view?.() || 'null')
    if (saved?.walletView) {
        const trail = saved.walletTrail?.length ? saved.walletTrail : [null, saved.walletView]
        trail.forEach((walletView, index) => {
            const state = { section: 'wallet', sectionDepth: index + 1, walletView, walletTrail: trail.slice(0, index + 1) }
            if (index === 0) history.replaceState(state, '')
            else history.pushState(state, '')
        })
    }
} catch {
    history.replaceState(null, '')
}
document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]')
    if (link) {
        event.preventDefault()
        window.WalletHost.explorer(link.href)
    }
}, true)
export function AndroidWallet() {
    const { refreshing, distance } = usePullRefresh('wallet')
    return <>
        {(refreshing || distance > 0) && <div className="pullRefreshIndicator" style={{ top: 'var(--app-top, 0px)', marginTop: refreshing ? 10 : distance / 3 }}><Spinner size={20} /></div>}
        <WalletErrorBoundary onError={() => window.WalletHost?.ready?.()}>{attempt => <WalletPage key={attempt} />}</WalletErrorBoundary>
    </>
}

createRoot(document.getElementById('root')).render(<AndroidWallet />)
