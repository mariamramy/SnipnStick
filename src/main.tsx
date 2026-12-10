import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Installable app (PWA) setup. Production builds only: in `npm run dev` a
// service worker would serve stale files while you edit.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const hadController = !!navigator.serviceWorker.controller
    void navigator.serviceWorker.register('/sw.js')
    // A new version was deployed and took over: reload once to use it.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) window.location.reload()
    })
  })
}

// Ask the browser to treat our IndexedDB (your stickers) as data to keep,
// not as cache it may clear when space runs low. Browsers may say no; that's fine.
if (navigator.storage?.persist) {
  void navigator.storage.persist()
}
