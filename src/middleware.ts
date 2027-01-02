import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { checkRateLimit } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ONE_MOMENT, WHOLE_MS, briefFetch, patientFetch, type Watch } from '@/lib/auth/patient-fetch'
import { sharedReads } from '@/lib/auth/shared-reads'
import { countVerifiedFactors, decodeJwtPayload, safeRedirectPath, sessionSatisfiesMfa } from '@/lib/auth/strong-auth'

const SECURITY_HEADERS: Record<string, string> = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self)',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
}

// CANOPY-OS-1 — same rule as next.config.mjs: a frame asked for by one of our own pages (a Canopy window) may show the page.
// Browsers set both headers themselves and no page can write them.
const ownFrame = (req: NextRequest) => req.headers.get('sec-fetch-dest') === 'iframe' && req.headers.get('sec-fetch-site') === 'same-origin'

function applySecurityHeaders(res: NextResponse): NextResponse {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    res.headers.set(key, value)
  }
  return res
}

// STALL-1 — the check could not be made in time. A page that needs it says so and tries again; it is never opened unchecked, and the person is
// not sent to sign in as if they had been signed out. Every other address carries on as it does when nobody is signed in.
const CHECKED = /^\/(admin|dashboard|onboarding|visa|businesses|chat|settings|owner|profile)(\/|$)/
function afterCheck(request: NextRequest, answer: NextResponse | null, watch: Watch): NextResponse {
  if (!watch.slow) return answer!
  console.error('[middleware] sign-in check too slow:', request.nextUrl.pathname)
  const to = answer?.headers.get('location'), sentAway = !!to && ['/login', '/pos'].includes(new URL(to, request.url).pathname)
  const passedUnknown = !to && /^\/(owner|profile)(\/|$)/.test(request.nextUrl.pathname)
  if (CHECKED.test(request.nextUrl.pathname) && (!answer || sentAway || passedUnknown))
    return applySecurityHeaders(new NextResponse(ONE_MOMENT, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '3' } }))
  return answer ?? applySecurityHeaders(NextResponse.next())
}

export async function middleware(request: NextRequest) {
  const watch: Watch = { slow: false }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>(done => { timer = setTimeout(() => { watch.slow = true; done(null) }, WHOLE_MS) })
  const answer = await Promise.race([guard(request, watch), late])
  clearTimeout(timer)
  const res = afterCheck(request, answer, watch)
  if (ownFrame(request)) res.headers.set('X-Frame-Options', 'SAMEORIGIN')
  return res
}

async function guard(request: NextRequest, watch: Watch): Promise<NextResponse> {
  const { pathname } = request.nextUrl

  // CI-E2E-1 diagnostic (CI-RED-2) — proves in the server log whether
  // middleware executes at all for the routes the e2e failures centre on,
  // and whether the two client-exposed Supabase vars are actually present
  // at runtime. Boolean/length only, never a value — safe in shared logs.
  if (process.env.CI && (pathname === '/login' || pathname === '/dashboard' || pathname === '/pos/terminal' || pathname === '/')) {
    console.log('[middleware:diag]', pathname,
      'NEXT_PUBLIC_SUPABASE_URL:', process.env.NEXT_PUBLIC_SUPABASE_URL ? `set(${process.env.NEXT_PUBLIC_SUPABASE_URL.length})` : 'MISSING',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY:', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ? `set(${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY.length})` : 'MISSING',
    )
  }

  if (pathname.startsWith('/monitoring')) return NextResponse.next()

  // ── COMMUNITY ENTRY ────────────────────────────────────────────────────────
  // CX-CLARITY-3 — the café-first redirect used to live HERE as well as in community/page.tsx. The
  // middleware copy was added deliberately (CX-CLARITY-1) because the page-level redirect() was
  // being absorbed into the RSC stream instead of surfacing as a real 307 on a fresh full-page
  // load. Middleware runs first, so this copy silently overrode the page — which is why removing
  // the page's branch in a053d3fe changed nothing in production.
  //
  // page.tsx now renders all three branches itself (café card + DiscoverFeed for one café, picker +
  // feed for several, feed alone for none), so there is nothing left for a redirect to do.
  //
  // The early return is KEPT on purpose. It is not leftover scaffolding: it short-circuits the rest
  // of this function for /community, and dropping it would newly route a PUBLIC page through the
  // Supabase session-refresh path below. That is a behaviour and latency change nobody asked for,
  // and it is not needed to remove a redirect.
  if (pathname === '/community') {
    return applySecurityHeaders(NextResponse.next())
  }

  // ── PUBLIC API ROUTES — rate limit by IP ──────────────────────────────────
  if (pathname.startsWith('/api/public/')) {
    const ip = request.headers.get('x-forwarded-for') ?? request.ip ?? 'anon'
    // EXTERNAL-LINKS — everyone in a shop shares one address, and so do its screens. The pickup screen asks 12 times a minute and
    // each customer watching an order 6 times, so 30 a minute for all of them together put "Rate limit exceeded" on the screen.
    // Reading gets 100 a minute, each pickup screen counts on its own, and anything that sends or saves stays at 30.
    const reading = request.method === 'GET'
    const rl = await checkRateLimit(reading ? 'standard' : 'public', !reading ? ip : pathname.startsWith('/api/public/pickup-display/') ? 'pub:' + ip + ':' + pathname : 'pub:' + ip)
    if (!rl.ok) {
      return applySecurityHeaders(NextResponse.json(
        { error: 'Rate limit exceeded. Try again later.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil((rl.reset - Date.now()) / 1000)) } }
      ))
    }
  }

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-next-pathname', pathname)

  let response = NextResponse.next({ request: { headers: requestHeaders } })

  // isProtected is used both by the main logic below AND the catch-all
  // failure fallback, so it's computed once, up front, outside the try.
  const isProtected =
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/onboarding') ||
    pathname.startsWith('/visa') ||
    pathname.startsWith('/businesses') ||
    pathname.startsWith('/chat') ||
    pathname.startsWith('/settings')

  function makeSupabase(ask = patientFetch(watch)) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !key) throw new Error('middleware: NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY not configured')
    return createServerClient(
      url,
      key,
      {
        global: { fetch: sharedReads(ask, { gate: true }) },
        cookies: {
          getAll() { return request.cookies.getAll() },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
            response = NextResponse.next({ request: { headers: requestHeaders } })
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            )
          },
        },
      }
    )
  }

  // AUTH-HARDEN-1 P1 — opt-in MFA, enforced. An owner who has enrolled an authenticator must finish
  // the second step before any signed-in page renders; a password alone (what phishing kits steal)
  // no longer reaches the dashboard for them. Owners with no verified factor are untouched.
  // `user` is the server-verified result of getUser() on the SAME client, so user.factors is fresh
  // from Supabase Auth and the access token read below is the one getUser() just accepted.
  async function mfaRedirect(
    sb: ReturnType<typeof makeSupabase>,
    user: { factors?: Array<{ status?: string | null }> | null },
  ): Promise<NextResponse | null> {
    const verified = countVerifiedFactors(user.factors)
    if (verified === 0) return null
    const { data: { session } } = await sb.auth.getSession()
    if (sessionSatisfiesMfa(decodeJwtPayload(session?.access_token ?? ''), verified)) return null
    const mfaUrl = new URL('/login/mfa', request.url)
    mfaUrl.searchParams.set('redirectTo', pathname)
    const res = NextResponse.redirect(mfaUrl)
    // carry any refreshed session cookies onto the redirect, or the browser keeps a stale token
    response.cookies.getAll().forEach(c => res.cookies.set(c))
    return applySecurityHeaders(res)
  }

  // Every branch below calls makeSupabase() (or checkRateLimit above, already
  // guarded). Middleware runs on nearly every route (see matcher) with no
  // Next.js error boundary of its own — an uncaught throw here previously
  // 500'd the ENTIRE site on every matched request (login included) instead
  // of degrading to "no session". Wrapping the whole auth-dependent block
  // means a missing/misconfigured Supabase env var or a transient outage
  // fails SAFE: protected routes redirect to /login exactly as they would
  // for a genuinely logged-out user, public/auth pages still render.
  try {
  // ── ADMIN ROUTES ──────────────────────────────────────────────────────────
  if (pathname.startsWith('/admin')) {
    const adminSb = makeSupabase()
    const { data: { user } } = await adminSb.auth.getUser()
    if (!user) return applySecurityHeaders(NextResponse.redirect(new URL('/login', request.url)))
    const adminMfa = await mfaRedirect(adminSb, user)
    if (adminMfa) return adminMfa
    const adminEmails = (process.env.ADMIN_EMAILS || '')
      .split(',').map(e => e.trim()).filter(Boolean)
    if (adminEmails.length > 0 && !adminEmails.includes(user.email || '')) {
      return applySecurityHeaders(NextResponse.redirect(new URL('/dashboard', request.url)))
    }
    return applySecurityHeaders(response)
  }

  // ── PROTECTED ROUTES — require auth ───────────────────────────────────────
  if (isProtected) {
    // Block POS employees from owner dashboard
    if (pathname.startsWith('/dashboard') || pathname.startsWith('/settings')) {
      const posEmp = request.cookies.get('pos_emp')
      if (posEmp?.value && ['cashier', 'supervisor'].includes(posEmp.value)) {
        const { data: { user } } = await makeSupabase().auth.getUser()
        if (!user) {
          return applySecurityHeaders(NextResponse.redirect(new URL('/pos', request.url)))
        }
        const ownerCheck = await makeSupabase().from('businesses')
          .select('id').eq('user_id', user.id).limit(1).maybeSingle()
        if (!ownerCheck.data) {
          return applySecurityHeaders(NextResponse.redirect(new URL('/pos', request.url)))
        }
        response.cookies.delete('pos_emp')
      }
    }

    const protectedSb = makeSupabase()
    const { data: { user } } = await protectedSb.auth.getUser()
    if (!user) {
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('redirectTo', pathname)
      return applySecurityHeaders(NextResponse.redirect(loginUrl))
    }
    const protectedMfa = await mfaRedirect(protectedSb, user)
    if (protectedMfa) return protectedMfa

    // ── TRIAL / SUBSCRIPTION CHECK ─────────────────────────────────────────
    // Always allow: billing, settings, data export (owner must access their data)
    const ALWAYS_ALLOWED = [
      '/dashboard/billing',
      '/dashboard/settings',
      '/dashboard/export',
      '/api/business/export',
    ]
    const isAlwaysAllowed = ALWAYS_ALLOWED.some(p => pathname.startsWith(p))

    if (!isAlwaysAllowed && pathname.startsWith('/dashboard')) {
      // STALL-2 — the person is already let in here; these two reads only label the answer with the trial. On 2 Jan at 1:12 am the database
      // was full, and a page that had passed its check waited 16 seconds for this label and then showed "One moment" instead of opening.
      const supabase = makeSupabase(briefFetch(watch))
      const { data: activeBizRow } = await supabase
        .from('user_active_business')
        .select('business_id')
        .eq('user_id', user.id)
        .maybeSingle()

      const selectedBizId: string | null = (activeBizRow as { business_id?: string } | null)?.business_id ?? null
      const { data: biz } = selectedBizId
        ? await supabase.from('businesses')
            .select('id, plan, subscription_status, trial_ends_at, plan_override_by, is_internal')
            .eq('id', selectedBizId)
            .eq('is_active', true)
            .maybeSingle()
        : await supabase.from('businesses')
            .select('id, plan, subscription_status, trial_ends_at, plan_override_by, is_internal')
            .eq('user_id', user.id)
            .eq('is_active', true)
            .limit(1)
            .maybeSingle()

      if (biz) {
        const now = new Date()
        const isInternal = !!(biz as { is_internal?: boolean | null }).is_internal
        const planOverridden = !!(biz as { plan_override_by?: string | null }).plan_override_by
        const status = (((biz as { subscription_status?: string | null }).subscription_status) ?? '').toLowerCase().trim()
        const isActive = status === 'active'
        const isTrialing = status === 'trial' || status === 'trialing'
        const rawTrialEnd = (biz as { trial_ends_at?: string | null }).trial_ends_at
        const trialEnd = rawTrialEnd ? new Date(rawTrialEnd) : null
        const trialExpired = isTrialing && !!trialEnd && trialEnd < now
        const isExpired = !isInternal && !planOverridden && !isActive && !(isTrialing && !trialExpired)

        const daysLeft = trialEnd && !trialExpired
          ? Math.ceil((trialEnd.getTime() - now.getTime()) / 86400000)
          : null

        if (isExpired) {
          response.headers.set('x-trial-expired', '1')
          response.headers.set('x-subscription-status', status)
        } else if (daysLeft !== null && daysLeft <= 3) {
          response.headers.set('x-trial-days-left', String(daysLeft))
        }
      }
    }

    return applySecurityHeaders(response)
  }

  // ── OWNER PHONE APP + ACCOUNT PAGE — MFA gate only (AUTH-HARDEN-1 P1) ────
  // These pages do their own sign-in handling; middleware adds ONLY the second-step check for
  // owners who enrolled MFA. No user → unchanged pass-through (no new login redirect here).
  if (pathname === '/owner' || pathname.startsWith('/owner/') || pathname === '/profile' || pathname.startsWith('/profile/')) {
    const gateSb = makeSupabase()
    const { data: { user } } = await gateSb.auth.getUser()
    if (user) {
      const gate = await mfaRedirect(gateSb, user)
      if (gate) return gate
    }
    return applySecurityHeaders(response)
  }

  // ── POS TERMINAL — block transactions when trial expired ──────────────────
  // /pos/terminal and /api/pos/sale are blocked on expired trial
  const isPOSTerminal = pathname === '/pos/terminal' || pathname.startsWith('/pos/terminal')
  const isPOSSaleAPI = pathname === '/api/pos/sale' || pathname.startsWith('/api/pos/sale')

  if (isPOSTerminal || isPOSSaleAPI) {
    // TILL-STALL — this only asks whether the plan has run out, and lets the sale through when it cannot find out. So it may not hold a sale: it
    // waited up to 18 seconds on a full database, and the till (which gives up at 20) sent the same sale again and again. The sale route checks who
    // is signed in for itself. The till page keeps the patient sign-in check, or a slow moment would show the login page.
    const brief = briefFetch(watch)
    const { data: { user } } = await makeSupabase(isPOSSaleAPI ? brief : undefined).auth.getUser()
    if (user) {
      const supabase = makeSupabase(brief)
      const { data: activeBizRow } = await supabase
        .from('user_active_business')
        .select('business_id')
        .eq('user_id', user.id)
        .maybeSingle()

      const selectedBizId: string | null = (activeBizRow as { business_id?: string } | null)?.business_id ?? null
      const { data: biz } = selectedBizId
        ? await supabase.from('businesses')
            .select('id, plan, subscription_status, trial_ends_at, plan_override_by, is_internal')
            .eq('id', selectedBizId)
            .eq('is_active', true)
            .maybeSingle()
        : await supabase.from('businesses')
            .select('id, plan, subscription_status, trial_ends_at, plan_override_by, is_internal')
            .eq('user_id', user.id)
            .eq('is_active', true)
            .limit(1)
            .maybeSingle()

      if (biz) {
        const now = new Date()
        const isInternal = !!(biz as { is_internal?: boolean | null }).is_internal
        const planOverridden = !!(biz as { plan_override_by?: string | null }).plan_override_by
        const status = (((biz as { subscription_status?: string | null }).subscription_status) ?? '').toLowerCase().trim()
        const isActive = status === 'active'
        const isTrialing = status === 'trial' || status === 'trialing'
        const rawTrialEnd = (biz as { trial_ends_at?: string | null }).trial_ends_at
        const trialEnd = rawTrialEnd ? new Date(rawTrialEnd) : null
        const trialExpired = isTrialing && !!trialEnd && trialEnd < now
        const isExpiredOrNoSub = !isInternal && !planOverridden && !isActive && !(isTrialing && !trialExpired)

        if (isExpiredOrNoSub) {
          if (isPOSSaleAPI) {
            return applySecurityHeaders(NextResponse.json(
              { error: 'Trial expired. Upgrade your plan to continue taking payments.', trial_expired: true },
              { status: 402 }
            ))
          }
          return applySecurityHeaders(
            NextResponse.redirect(new URL('/billing?reason=trial_expired', request.url))
          )
        }
      }
    }
  }

  // ── AUTH PAGES — redirect logged-in owners away ───────────────────────────
  const isAuthPage =
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/forgot-password' ||
    pathname.startsWith('/auth')

  if (isAuthPage) {
    const { data: { user } } = await makeSupabase().auth.getUser()
    if (user) {
      // EXTERNAL-1 — only a page of this site: a login link carrying another address sent a signed-in owner there.
      const redirectTo = safeRedirectPath(request.nextUrl.searchParams.get('redirectTo'))
      return applySecurityHeaders(NextResponse.redirect(new URL(redirectTo, request.url)))
    }
    return applySecurityHeaders(response)
  }

  // ── ROOT ──────────────────────────────────────────────────────────────────
  if (pathname === '/') {
    const { data: { user } } = await makeSupabase().auth.getUser()
    if (user) {
      // Send authenticated users to dashboard — dashboard/page.tsx handles
      // the onboarding_complete check and redirects if needed.
      // Previously redirected to /pos/terminal which chained to /onboarding
      // via pos/layout.tsx when the business query returned empty.
      return applySecurityHeaders(NextResponse.redirect(new URL('/dashboard', request.url)))
    }
    // Unauthenticated: serve the marketing landing page — no redirect
    return applySecurityHeaders(response)
  }

  return applySecurityHeaders(response)
  } catch (err) {
    // Fail safe, not hard — see the comment above the try. A misconfigured/
    // unreachable Supabase must never take the whole site down; treat it
    // the same as "no session" (protected routes -> /login, everything
    // else falls through unauthenticated) and log loudly so it's obvious
    // in server logs rather than silently swallowed.
    console.error('[middleware] auth check failed — failing safe:', err)
    if (pathname.startsWith('/admin') || isProtected) {
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('redirectTo', pathname)
      return applySecurityHeaders(NextResponse.redirect(loginUrl))
    }
    return applySecurityHeaders(response)
  }
}

export const config = {
  matcher: [
    '/',
    '/community',
    '/login',
    '/signup',
    '/forgot-password',
    '/auth/:path*',
    '/admin/:path*',
    '/admin',
    '/dashboard/:path*',
    '/onboarding/:path*',
    '/businesses/:path*',
    '/businesses',
    '/visa/:path*',
    '/chat/:path*',
    '/settings/:path*',
    '/owner/:path*',
    '/profile',
    '/profile/:path*',
    '/api/public/:path*',
    '/pos/terminal',
    '/pos/terminal-next', // TILL-NEXT — the trial copy of the till gets the same checks
    '/api/pos/sale',
  ],
}
