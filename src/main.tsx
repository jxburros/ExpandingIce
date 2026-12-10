import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App'

declare const __SINGLE__: boolean
createRoot(document.getElementById('root')!).render(<App />)

// Offline support for the hosted (multi-file) build.
if (!__SINGLE__ && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol) && window.top === window && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => {})
}
