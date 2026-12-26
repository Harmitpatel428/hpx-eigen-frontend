import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { App } from './App.tsx'
import { BrokenPage } from './account/BrokenPage'
import { Crash, watch } from './services/reports'

watch()

createRoot(document.getElementById('root')!).render(
  <Crash fallback={<BrokenPage />}>
    <App />
  </Crash>,
)

// Self-heal: unregister any previously-installed service worker + clear its caches. The offline SW was
// caching a stale app shell; removing it on load fixes browsers that still have it registered.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  if (window.caches) caches.keys().then((ks) => ks.forEach((k) => caches.delete(k))).catch(() => {});
}
