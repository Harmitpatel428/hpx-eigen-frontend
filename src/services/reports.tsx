/**
 * Error reports (Sentry). Its code is a quarter of the start script, so it comes once the page stands, or at the first
 * error. What breaks before it is there waits here and is sent then.
 */
import { Component, type ReactNode } from 'react';
import type * as Sentry from '@sentry/react';

type Send = (S: typeof Sentry) => void;
const waiting: Send[] = [];
let sentry: typeof Sentry | undefined, coming = false, stop = () => {};
const address = () => import.meta.env.VITE_SENTRY_DSN as string | undefined;

/** The links in our letters carry a secret (`?token=…`): a report says which page it was, never the secret. */
function clean<E extends Sentry.Event>(event: E): E {
  for (const part of ['request', 'breadcrumbs', 'contexts', 'spans'] as const)
    if (event[part]) event[part] = JSON.parse(JSON.stringify(event[part]).replace(/([?&]token=)[^&#"\\\s]+/g, '$1'));
  return event;
}

function load() {
  if (sentry || coming || !address()) return;
  coming = true;
  import('@sentry/react').then((S) => {
    stop(); // from here on its own integrations listen
    S.init({
      dsn: address(),
      integrations: [
        // traceFetch/traceXHR default to true and are NOT gated on tracesSampleRate:
        // browserTracingIntegration calls instrumentOutgoingRequests() unconditionally
        // (@sentry/browser tracing/request.js), which wraps window.fetch + XHR on every
        // request. Lowering the sample rate only drops span recording, not the wrapper.
        S.browserTracingIntegration({ traceFetch: false, traceXHR: false }),
        // httpClientIntegration was a second, independent fetch/XHR wrapper. Failed-request
        // reporting is already covered by the axios interceptors in services/http.ts.
        S.captureConsoleIntegration({ levels: ['error'] }),
      ],
      tracesSampleRate: 1.0, // Set to 100% for now to catch everything
      environment: import.meta.env.MODE,
      beforeSend: clean,
      beforeSendTransaction: clean,
    });
    sentry = S;
    waiting.splice(0).forEach((send) => send(S));
  }).catch(() => { coming = false; }); // no connection: the next error tries again
}

function send(what: Send) {
  if (sentry) return what(sentry);
  if (!address() || waiting.length >= 50) return;
  waiting.push(what);
  load();
}

/** `tags`: plain facts beside the error, never what someone typed. */
export const report = (error: unknown, tags?: Record<string, string | number>) => send((S) => S.captureException(error, { tags }));

/** From the first line of the app: listens until Sentry does, and fetches it when the page has had its time. */
export function watch() {
  if (!address()) return;
  const log = console.error;
  const thrown = (e: ErrorEvent) => report(e.error ?? e.message), refused = (e: PromiseRejectionEvent) => report(e.reason);
  // Sentry sends an error object once, however often it is thrown, logged and caught.
  console.error = (...said: unknown[]) => {
    log(...said);
    const error = said.find((s) => s instanceof Error);
    if (error) report(error); else send((S) => S.captureMessage(said.map(String).join(' '), 'error'));
  };
  window.addEventListener('error', thrown);
  window.addEventListener('unhandledrejection', refused);
  stop = () => { console.error = log; window.removeEventListener('error', thrown); window.removeEventListener('unhandledrejection', refused); };
  setTimeout(load, 5000);
}

/** A plain sentence in place of a page that crashed. React logs the crash, and the log is reported. */
export class Crash extends Component<{ fallback: ReactNode; children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  render() { return this.state.crashed ? this.props.fallback : this.props.children; }
}
