import { createElement, useEffect, useState } from "react"
import ChatPage from "./pages/Chat/ChatPage"
import AuthPage from "./pages/Auth/AuthPage"
import Splash from "./components/Splash/Splash"
import Spinner from "./components/Spinner/Spinner"
import UpdateGate from "./components/UpdateGate/UpdateGate"
import { currentUser, logout } from "./api/auth"
import { clearSession, hasSession, watchSession } from "./api/client"
import { SectionContext, useSection } from "./utils/section"
import WalletLoadError, { WalletErrorBoundary } from "./features/buysell/wallet/pages/WalletLoadError"
import { showAccountTheme } from "./utils/theme"
import './App.css'
import { usePullRefresh } from './utils/usePullRefresh'
import { checkVersion } from './utils/appUpdate'
import SectionHeader from './components/SectionHeader/SectionHeader'

let walletPage
function WalletSection() {
  const [page, setPage] = useState(() => walletPage)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (walletPage) return
    let active = true
    import('./features/buysell/wallet/pages/WalletPage').then(({ default: Page }) => {
      walletPage = Page
      if (active) setPage(() => Page)
    }).catch(() => {
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [retry])

  if (failed) return <WalletLoadError onRetry={() => { setFailed(false); setRetry(value => value + 1) }} />
  if (!page) return <main className="sectionLoading" aria-label="Crypto Wallet" aria-busy="true"><Spinner size={28} /></main>
  return <WalletErrorBoundary>{attempt => createElement(page, { key: attempt })}</WalletErrorBoundary>
}

function App() {
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(hasSession)
  const { section, openSection, resetSection } = useSection()
  const { refresh, refreshing, distance } = usePullRefresh(user ? section : 'auth')

  useEffect(() => {
    const refreshApp = event => event.detail.waitUntil(checkVersion())
    window.addEventListener('civenth-refresh', refreshApp)
    return () => window.removeEventListener('civenth-refresh', refreshApp)
  }, [])

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Tab') e.preventDefault()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    if (!hasSession()) return
    currentUser()
      .then((next) => {
        showAccountTheme(next.id)
        setUser(next)
      })
      .catch(() => {
        showAccountTheme(null)
        setUser(null)
      })
      .finally(() => setChecking(false))
  }, [])

  useEffect(() => watchSession(() => {
    if (!hasSession()) {
      showAccountTheme(null)
      setUser(null)
      return
    }
    currentUser()
      .then((next) => {
        showAccountTheme(next.id)
        setUser((prev) => (prev?.id === next.id ? prev : next))
      })
      .catch((error) => {
        if (error.status !== 401) return
        showAccountTheme(null)
        setUser(null)
      })
  }), [])

  const handleLogin = (next) => {
    resetSection()
    showAccountTheme(next.id)
    setUser(next)
  }

  const handleLogout = () => {
    logout()
    showAccountTheme(null)
    setUser(null)
  }

  const handleAccountGone = () => {
    clearSession()
    showAccountTheme(null)
    setUser(null)
  }

  return (
    <UpdateGate>
    {checking ? <Splash /> : user ? (
      <SectionContext.Provider value={{ section, openSection }}>
        <div className="appShell">
        <SectionHeader onRefresh={refresh} refreshing={refreshing} />
        {(refreshing || distance > 0) && <div className="pullRefreshIndicator" style={{ marginTop: refreshing ? 10 : distance / 3 }}><Spinner size={20} /></div>}
        <div className="sectionStage">
        <div style={section === 'chat' ? undefined : { display: 'none' }}>
          <ChatPage key={user.id} user={user} onLogout={handleLogout} onUserChange={setUser} onAccountGone={handleAccountGone} />
        </div>
        {section === 'wallet' && <WalletSection key={user.id} />}
        {section === 'market' && <main className="marketPlaceholder"><h1>Buy &amp; Sell</h1><p>Coming soon</p></main>}
        </div>
        </div>
      </SectionContext.Provider>
    ) : <AuthPage onLogin={handleLogin} />}
    </UpdateGate>
  )
}

export default App
