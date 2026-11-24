import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import App from './App.jsx'
import { restoreSection } from './utils/section'
import { hasSession } from './api/client'
import { initTheme } from './utils/theme'

initTheme(hasSession())
if (hasSession()) restoreSection()

document.addEventListener('contextmenu', (event) => {
  if (!event.target.closest?.('input, textarea, [contenteditable="true"]')) event.preventDefault()
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
