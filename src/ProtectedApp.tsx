import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { DepartmentProvider } from './context/DepartmentContext';
import { AppLayout } from './components/layout/AppLayout';
import { OverviewPage } from './pages/OverviewPage';

// Import your actual ProtectedRoute from the correct path
import { ProtectedRoute } from './auth/guards/ProtectedRoute';

/** The code of each page, by the first word of its address. */
const PAGES = {
  leads: () => import('./pages/LeadsPage').then(m => ({ default: m.LeadsPage })),
  contacts: () => import('./pages/ContactsPage').then(m => ({ default: m.ContactsPage })),
  pipeline: () => import('./pages/PipelineAnalyticsPage').then(m => ({ default: m.PipelineAnalyticsPage })),
  activities: () => import('./pages/ActivitiesPage').then(m => ({ default: m.ActivitiesPage })),
  invoices: () => import('./pages/InvoicesPage').then(m => ({ default: m.InvoicesPage })),
  payments: () => import('./pages/PaymentsPage').then(m => ({ default: m.PaymentsPage })),
  settings: () => import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage })),
  documentation: () => import('./pages/DocumentationPage').then(m => ({ default: m.DocumentationPage })),
  'recycle-bin': () => import('./pages/RecycleBinPage').then(m => ({ default: m.RecycleBinPage })),
  'portal-preview': () => import('./pages/ClientPortalPage').then(m => ({ default: m.PortalPreviewPage })),
  configuration: () => import('./pages/ConfigurationPage').then(m => ({ default: m.ConfigurationPage })),
  reports: () => import('./pages/ReportsPage').then(m => ({ default: m.ReportsPage })),
  process: () => import('./pages/ProcessQueuePage').then(m => ({ default: m.ProcessQueuePage })),
};
const LeadsPage = React.lazy(PAGES.leads);
const ContactsPage = React.lazy(PAGES.contacts);
const PipelinePage = React.lazy(PAGES.pipeline);
const ActivitiesPage = React.lazy(PAGES.activities);
const InvoicesPage = React.lazy(PAGES.invoices);
const PaymentsPage = React.lazy(PAGES.payments);
const SettingsPage = React.lazy(PAGES.settings);
const DocumentationPage = React.lazy(PAGES.documentation);
const RecycleBinPage = React.lazy(PAGES['recycle-bin']);
const PortalPreviewPage = React.lazy(PAGES['portal-preview']);
const ConfigurationPage = React.lazy(PAGES.configuration);
const ReportsPage = React.lazy(PAGES.reports);
const ProcessQueuePage = React.lazy(PAGES.process);

// The page someone opens is fetched while the server still says who they are, not after.
PAGES[window.location.pathname.split('/')[1] as keyof typeof PAGES]?.().catch(() => {}); // asked for again, and any problem shown, where the page is needed

const PageFallback =() => (
  <div className="flex h-full items-center justify-center">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-200 border-t-gray-900" />
  </div>
);

export default function ProtectedApp() {
  return (
    <DepartmentProvider>
        <Routes>
          <Route element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }>
            <Route path="/overview" element={<OverviewPage />} />
            <Route path="/leads" element={<React.Suspense fallback={<PageFallback />}><LeadsPage /></React.Suspense>} />
            <Route path="/contacts" element={<React.Suspense fallback={<PageFallback />}><ContactsPage /></React.Suspense>} />
            <Route path="/pipeline" element={<React.Suspense fallback={<PageFallback />}><PipelinePage /></React.Suspense>} />
            <Route path="/activities" element={<React.Suspense fallback={<PageFallback />}><ActivitiesPage /></React.Suspense>} />
            <Route path="/invoices" element={<React.Suspense fallback={<PageFallback />}><InvoicesPage /></React.Suspense>} />
            <Route path="/payments" element={<React.Suspense fallback={<PageFallback />}><PaymentsPage /></React.Suspense>} />
            <Route path="/settings" element={<React.Suspense fallback={<PageFallback />}><SettingsPage /></React.Suspense>} />
            <Route path="/configuration" element={<ProtectedRoute requireAnyPermission={['case-field:view', 'case-type:view', 'case-engine:manage']}><React.Suspense fallback={<PageFallback />}><ConfigurationPage /></React.Suspense></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute requirePermission="doc:view"><React.Suspense fallback={<PageFallback />}><ReportsPage /></React.Suspense></ProtectedRoute>} />
            <Route path="/process" element={<ProtectedRoute requirePermission="process:view" fallback={<Navigate to="/overview" replace />}><React.Suspense fallback={<PageFallback />}><ProcessQueuePage /></React.Suspense></ProtectedRoute>} />
            <Route path="/documentation"element={<React.Suspense fallback={<PageFallback />}><DocumentationPage /></React.Suspense>} />
            <Route path="/recycle-bin" element={<React.Suspense fallback={<PageFallback />}><RecycleBinPage /></React.Suspense>} />
            <Route path="/portal-preview/:caseId" element={<React.Suspense fallback={<PageFallback />}><PortalPreviewPage /></React.Suspense>} />
          </Route>
          <Route path="/" element={<Navigate to="/overview" replace />} />
          <Route path="*" element={<Navigate to="/overview" replace />} />
        </Routes>
      </DepartmentProvider>
  );
}
