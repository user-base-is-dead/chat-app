import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import './androidWallet.css'
import { initTheme, setThemeChoice } from './utils/theme'
import WalletPage from './features/buysell/wallet/pages/WalletPage'

document.documentElement.classList.add('androidWallet')
initTheme()
setThemeChoice(window.WalletHost.dark() ? 'dark' : 'light')
document.addEventListener('click', (event) => {
    const menu = event.target.closest('button[aria-label="More"]')
    if (menu) {
        event.stopPropagation()
        const r = menu.getBoundingClientRect()
        window.WalletHost.menu((r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight)
    }
    const link = event.target.closest('a[href]')
    if (link) {
        event.preventDefault()
        window.WalletHost.explorer(link.href)
    }
}, true)
createRoot(document.getElementById('root')).render(<WalletPage />)
