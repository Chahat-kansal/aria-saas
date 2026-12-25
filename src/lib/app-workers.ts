/**
 * TEAM-8 — the background workers this app registers on purpose, by the part of the site each looks after. One list, read by every clean-up that
 * removes workers: the plain script in app/layout.tsx, PWARegister.tsx and chunk-recovery.ts. The clean-ups are for the old site-wide worker
 * (/aria-sw.js at "/"), which served pages whose code a later deploy had deleted. They used to remove the staff app's and the owner app's workers as
 * well, and with them opening with no signal and phone notices. app-workers.test.ts goes red when a worker is registered and not listed here.
 */
export const APP_WORKER_SCOPES = ['/community/', '/inventory/', '/pos/terminal', '/staff/', '/owner/'] as const
/** `scope` is the full address a browser gives. Matched from the start of its path, so "/dashboard/staff/" is not the staff app. */
export function isAppWorker(scope: string): boolean {
  const path = scope.replace(/^[a-z]+:\/\/[^/]+/i, '')
  return APP_WORKER_SCOPES.some(s => path.indexOf(s) === 0)
}
