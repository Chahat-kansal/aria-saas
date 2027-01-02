// MOBILE-CHECK-1 (19 Dec 2026): the owner's floating Aria button was meant for "inside the product"
// only, but it rendered on public customer pages (e.g. /sip-ff5055, where it sat on top of the
// bottom bar's "More" tab and blocked it) and on the staff inventory app. The original exclusions
// are kept; customer-, staff- and public-facing surfaces are now excluded too.

const ORIGINAL_EXCLUDED = ['/pos', '/', '/login', '/signup', '/staff/login', '/staff/accept-invite', '/staff/reset-password', '/dashboard/ask-aria']

/** First path segments that are customer-, staff- or public-facing (never the owner's workspace). */
const PUBLIC_SEGMENTS = new Set([
  'inventory', 'kiosk', 'kiosk-tablet', 'pickup-display', 'display', 'book', 'menu', 'store', 'track', 'deliver',
  'receipt', 'invoice', 'quote', 'share', 'shared', 'loyalty', 'in-store', 'staff-portal', 'about',
  'pricing', 'security', 'contact', 'privacy', 'terms', 'vs', 'docs', 'demo', 'download', 'install-chat',
  'community', 'staff', // EXTERNAL-1: the owner's button sat on the customer community and the staff portal
  'forgot-password', 'verify-email', 'goodbye', 'offline', 'print', 'data-deletion', 'tiktokverification',
])

/** Every top-level route folder in src/app that is NOT the [slug] customer page. */
const APP_SEGMENTS = new Set([
  'about', 'admin', 'api', 'auth', 'billing', 'book', 'bottletest', 'businesses', 'community', 'contact',
  'dashboard', 'data-deletion', 'deliver', 'demo', 'dev', 'display', 'docs', 'download', 'forgot-password', 'goodbye',
  'in-store', 'inngest', 'install-chat', 'inventory', 'invoice', 'kiosk', 'kiosk-tablet', 'login', 'loyalty',
  'menu', 'monitoring', 'offline', 'onboarding', 'owner', 'pickup-display', 'pos', 'pricing', 'print',
  'privacy', 'profile', 'quote', 'receipt', 'security', 'share', 'shared', 'signup', 'staff', 'staff-portal',
  'store', 'terms', 'tiktokverification', 'track', 'verify-email', 'visa', 'vs', 'chat', 'settings',
])

export function showFloatingAria(pathname: string): boolean {
  if (ORIGINAL_EXCLUDED.some(p => pathname === p || pathname.startsWith(p + '/'))) return false
  const first = pathname.split('/')[1] ?? ''
  if (PUBLIC_SEGMENTS.has(first)) return false
  if (/^\/owner\/[^/]+\/phone\/?$/.test(pathname)) return false // the phone's home screen has Aria herself, and her icon in the dock
  if (/^\/owner\/[^/]+\/(rest|space\/replay)\/?$/.test(pathname)) return false // it would lie on the film's buttons, and Clock off is meant to be quiet
  if (!APP_SEGMENTS.has(first)) return false // a business slug → the customer-facing [slug] pages
  return true
}
