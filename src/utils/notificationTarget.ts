// ponytail: hand-mirrored from ProtectedApp.tsx (static paths only); derive from a shared route table if routes start changing often.
export const REGISTERED_ROUTES: { path: string; permission?: string }[] = [
  { path: '/overview' },
  { path: '/leads' },
  { path: '/contacts' },
  { path: '/pipeline' },
  { path: '/activities' },
  { path: '/invoices' },
  { path: '/payments' },
  { path: '/settings' },
  { path: '/configuration' },
  { path: '/reports', permission: 'doc:view' },
  { path: '/process', permission: 'process:view' },
  { path: '/documentation' },
  { path: '/recycle-bin' },
];

/** Returns actionUrl (query preserved) only if it is an in-app registered route the user may open. */
export function resolveNotificationTarget(
  actionUrl: string | null | undefined,
  can: (permission: string) => boolean,
): string | null {
  if (typeof actionUrl !== 'string' || !actionUrl.startsWith('/') || actionUrl.startsWith('//')) return null;
  const pathname = actionUrl.split(/[?#]/)[0];
  const route = REGISTERED_ROUTES.find(r => r.path === pathname);
  if (!route) return null;
  if (route.permission && !can(route.permission)) return null;
  return actionUrl;
}
