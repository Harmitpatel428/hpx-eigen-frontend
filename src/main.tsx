import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { App } from './App.tsx'
import * as Sentry from '@sentry/react'
import { knownFirm } from './auth/session'
import { tabIcon } from './brand/tab'

Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  integrations: [
    // traceFetch/traceXHR default to true and are NOT gated on tracesSampleRate:
    // browserTracingIntegration calls instrumentOutgoingRequests() unconditionally
    // (@sentry/browser tracing/request.js), which wraps window.fetch + XHR on every
    // request. Lowering the sample rate only drops span recording, not the wrapper.
    Sentry.browserTracingIntegration({ traceFetch: false, traceXHR: false }),
    // httpClientIntegration was a second, independent fetch/XHR wrapper. Failed-request
    // reporting is already covered by the axios interceptors in services/api.ts.
    Sentry.captureConsoleIntegration({ levels: ['error'] })
  ],
  tracesSampleRate: 1.0, // Set to 100% for now to catch everything
  environment: import.meta.env.MODE,
  // Ensure unhandled promise rejections are caught
  beforeSend(event) {
    return event;
  }
});

// The tab is the firm's from the start, not only once the server has answered. The sign-in page is HPX Eigen's.
const firm = knownFirm()
if (firm && window.location.pathname !== '/login') { document.title = firm.name; tabIcon(firm) }

createRoot(document.getElementById('root')!).render(
  <Sentry.ErrorBoundary fallback={<p>An error occurred.</p>}>
    <App />
  </Sentry.ErrorBoundary>,
)

// Self-heal: unregister any previously-installed service worker + clear its caches. The offline SW was
// caching a stale app shell; removing it on load fixes browsers that still have it registered.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  if (window.caches) caches.keys().then((ks) => ks.forEach((k) => caches.delete(k))).catch(() => {});
}
