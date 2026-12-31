import { lazy } from 'react';

/** Fetched before somebody presses, once the list stands. */
export const loadPanels = () => import('./ProcessPanels');
export const ProcessCaseDetailPanel = lazy(() => loadPanels().then(m => ({ default: m.ProcessCaseDetailPanel })));
export const ComponentPanel = lazy(() => loadPanels().then(m => ({ default: m.ComponentPanel })));
export const ReturnToDocumentationDialog = lazy(() => loadPanels().then(m => ({ default: m.ReturnToDocumentationDialog })));
export const AssignComponentModal = lazy(() => loadPanels().then(m => ({ default: m.AssignComponentModal })));
export const OldCases = lazy(() => loadPanels().then(m => ({ default: m.OldCases })));
export const OldMine = lazy(() => loadPanels().then(m => ({ default: m.OldMine })));
