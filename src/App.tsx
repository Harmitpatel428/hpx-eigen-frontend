import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './utils/queryClient';
import { watchConnection } from './connection/watch';
import { AuthProvider } from './auth/context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { BrokenPage } from './account/BrokenPage';
import { Crash } from './services/reports';
import { AppToaster } from './components/notifications/AppToaster';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { WelcomePage } from './pages/WelcomePage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { AcceptInvitePage } from './pages/AcceptInvitePage';
import { DocumentPreviewPage } from './pages/DocumentPreviewPage';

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
// For a firm's clients only, so nobody who signs in downloads it.
const MandateUploadPage = React.lazy(() => import('./pages/MandateUploadPage').then((m) => ({ default: m.MandateUploadPage })));

export const App: React.FC = () => {
  useEffect(() => watchConnection(queryClient), []);
  return (
    <>
      <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <AppToaster />
            <Crash fallback={<BrokenPage />}>
              <Routes>
              {/* Public routes — no auth required */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/welcome" element={<WelcomePage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/accept-invite" element={<AcceptInvitePage />} />
              <Route path="/mandate/upload" element={<React.Suspense fallback={null}><MandateUploadPage /></React.Suspense>} />
              {/* Document viewer: NOT behind ProtectedRoute, so the content request starts at once
                  instead of after the app boots and /users/me returns. Not public either: the page
                  sends the stored Bearer token, redirects to /login without one or on a 401, and the
                  server re-authorizes every request. */}
              <Route path="/documents/:kind/:id/preview" element={<DocumentPreviewPage />} />
              
              {/* Everything else loads the full app shell with providers */}
              <Route path="/*" element={
                <React.Suspense fallback={
                  <div className="app-opening" style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center' }}>
                    <div style={{ width: '32px', height: '32px', border: '2px solid #e5e7eb', borderTopColor: '#111827', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                  </div>
                }>
                  <ProtectedApp />
                </React.Suspense>
              } />
              </Routes>
            </Crash>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
      </ThemeProvider>
      <DevAgentation />
    </>
  );
};

export default App;
