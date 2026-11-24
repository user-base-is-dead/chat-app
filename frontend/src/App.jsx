import { lazy, Suspense, useEffect, useState } from "react"
import ChatPage from "./pages/Chat/ChatPage"
import AuthPage from "./pages/Auth/AuthPage"
import Splash from "./components/Splash/Splash"
import UpdateGate from "./components/UpdateGate/UpdateGate"
import { currentUser, logout } from "./api/auth"
import { clearSession, hasSession, watchSession } from "./api/client"
import { SectionContext, useSection } from "./utils/section"
import WalletLoadError from "./features/buysell/wallet/pages/WalletLoadError"
import { showAccountTheme } from "./utils/theme"
import './App.css'

const WalletPage = lazy(() => import('./features/buysell/wallet/pages/WalletPage').catch(() => ({ default: WalletLoadError })))

function App() {
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(hasSession)
  const { section, openSection, resetSection } = useSection()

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
        <div style={section === 'chat' ? undefined : { display: 'none' }}>
          <ChatPage key={user.id} user={user} onLogout={handleLogout} onUserChange={setUser} onAccountGone={handleAccountGone} />
        </div>
        {section === 'wallet' && <Suspense fallback={<Splash />}><WalletPage key={user.id} /></Suspense>}
      </SectionContext.Provider>
    ) : <AuthPage onLogin={handleLogin} />}
    </UpdateGate>
  )
}

export default App
