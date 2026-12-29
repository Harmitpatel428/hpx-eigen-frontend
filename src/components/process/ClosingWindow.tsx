import { lazy, Suspense, type ComponentProps } from 'react';
import type { ClosingWindow as Windows } from './ClosingWindows';

export type { ClosingStep } from './ClosingWindows';
const Loaded = lazy(() => import('./ClosingWindows').then(m => ({ default: m.ClosingWindow })));

/** Fetched when somebody opens one: the pages that offer these windows stay as light as they were. */
export const ClosingWindow = (props: ComponentProps<typeof Windows>) => <Suspense fallback={null}><Loaded {...props} /></Suspense>;
