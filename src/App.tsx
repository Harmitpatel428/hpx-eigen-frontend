import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import * as Sentry from '@sentry/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './utils/queryClient';
import { AuthProvider } from './auth/context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppToaster } from './components/notifications/AppToaster';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { WelcomePage } from './pages/WelcomePage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { AcceptInvitePage } from './pages/AcceptInvitePage';
import { ClientPortalPage } from './pages/ClientPortalPage';
import { MandateUploadPage } from './pages/MandateUploadPage';
import { DocumentPreviewPage } from './pages/DocumentPreviewPage';

// ─── Error Boundary that wraps EVERYTHING ──────────────────────────
class GlobalErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  
  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[GlobalErrorBoundary]', error, errorInfo);
  }
  
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ 
          display: 'flex', 
          minHeight: '100vh', 
          alignItems: 'center', 
          justifyContent: 'center',
          background: '#f9fafb',
          padding: '2rem',
          fontFamily: 'system-ui, sans-serif'
        }}>
          <div style={{ 
            maxWidth: '500px', 
            background: 'white', 
            padding: '2rem', 
            borderRadius: '24px',
            boxShadow: '0 4px 24px rgba(0,0,0,0.08)'
          }}>
            <h1 style={{ color: '#dc2626', fontSize: '1.25rem', fontWeight: 600, marginBottom: '1rem' }}>
              Critical Error
            </h1>
            <pre style={{ 
              background: '#f3f4f6', 
              padding: '1rem', 
              borderRadius: '12px', 
              fontSize: '0.875rem',
              overflow: 'auto',
              color: '#374151'
            }}>
              {this.state.error?.message}
            </pre>
            <p style={{ marginTop: '1rem', color: '#6b7280', fontSize: '0.875rem' }}>
              Open DevTools Console for full stack trace.
            </p>
            <button 
              onClick={() => window.location.reload()}
              style={{
                marginTop: '1rem',
                padding: '0.75rem 1.5rem',
                background: '#111827',
                color: 'white',
                border: 'none',
                borderRadius: '12px',
                cursor: 'pointer',
                fontSize: '0.875rem'
              }}
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ─── Dev-only: agentation visual feedback (lives in parent node_modules) ──
// endpoint connects to the local agentation-server.mjs (MCP + HTTP bridge).
// Never rendered in production — import.meta.env.DEV guard + dynamic import.
// Use 127.0.0.1 explicitly — on Windows, 'localhost' can resolve to ::1 (IPv6)
// which fails when the server only binds to 127.0.0.1 (IPv4).
const AGENTATION_ENDPOINT = 'http://127.0.0.1:4747';

function DevAgentation() {
  const [Comp, setComp] = useState<React.ComponentType<{ endpoint?: string }> | null>(null);
  const [serverReady, setServerReady] = useState(false);

  useEffect(() => {
    if (!import.meta.env.DEV) return;

    // Wipe stale "undefined" session keys written before the server was wired up.
    // Without this, the toolbar loops on GET /sessions/undefined → 404 forever.
    try {
      Object.keys(localStorage)
        .filter(k => k.startsWith('agentation-session-') && localStorage.getItem(k) === 'undefined')
        .forEach(k => localStorage.removeItem(k));
    } catch {}

    import('agentation')
      .then(m => setComp(() => m.Agentation))
      .catch(() => {});

    // Only pass endpoint after the server is confirmed healthy — avoids
    // ERR_CONNECTION_REFUSED console noise when the server starts after the app.
    let cancelled = false;
    const probe = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(`${AGENTATION_ENDPOINT}/health`, {
          signal: AbortSignal.timeout(800),
        });
        if (res.ok) { setServerReady(true); return; }
      } catch {}
      if (!cancelled) setTimeout(probe, 2000);
    };
    probe();
    return () => { cancelled = true; };
  }, []);

  // Render immediately once the component loads; endpoint passed only when server is healthy.
  // This ensures the toolbar is always visible — it starts in clipboard mode and upgrades to
  // Agent Sync mode once the health probe confirms the server is up.
  return Comp ? <Comp endpoint={serverReady ? AGENTATION_ENDPOINT : undefined} /> : null;
}

// ─── Protected App Shell (lazy loaded) ─────────────────────────────
const ProtectedApp = React.lazy(() => import('./ProtectedApp'));

export const App: React.FC = () => {
  return (
    <GlobalErrorBoundary>
      <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <AppToaster />
            <Sentry.ErrorBoundary fallback={<p>An unexpected error occurred. Please refresh.</p>} showDialog>
              <Routes>
              {/* Public routes — no auth required */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/welcome" element={<WelcomePage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/accept-invite" element={<AcceptInvitePage />} />
              <Route path="/client-portal" element={<ClientPortalPage />} />
              <Route path="/mandate/upload" element={<MandateUploadPage />} />
              {/* Document viewer: NOT behind ProtectedRoute, so the content request starts at once
                  instead of after the app boots and /users/me returns. Not public either: the page
                  sends the stored Bearer token, redirects to /login without one or on a 401, and the
                  server re-authorizes every request. */}
              <Route path="/documents/:kind/:id/preview" element={<DocumentPreviewPage />} />
              
              {/* Everything else loads the full app shell with providers */}
              <Route path="/*" element={
                <React.Suspense fallback={
                  <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center' }}>
                    <div style={{ width: '32px', height: '32px', border: '2px solid #e5e7eb', borderTopColor: '#111827', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                  </div>
                }>
                  <ProtectedApp />
                </React.Suspense>
              } />
              </Routes>
            </Sentry.ErrorBoundary>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
      </ThemeProvider>
      <DevAgentation />
    </GlobalErrorBoundary>
  );
};

export default App;
