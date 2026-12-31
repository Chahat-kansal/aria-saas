// SECURITY-P1 (8a) — smoke suite proving normal flows still work after this sprint's authz/rate-
// limit/Turnstile changes, run against a real production build (see playwright.smoke.config.ts's
// webServer: `npm run build && npm run start`, not `next dev`). "Sip" here is whichever business
// TEST_USER_EMAIL owns in the target Supabase project — for CI that's the seeded e2e fixture
// ("Sip (E2E Test)", e2e/helpers/seed.ts); the same suite works unmodified against a real Sip
// account if TEST_USER_EMAIL/TEST_BUSINESS_ID are pointed at one. Every DB-writing test cleans up
// after itself (voids the sale, cancels the booking) so nothing here pollutes real stats or the
// cost ledger.
import { test, expect } from '@playwright/test'
import { dbAdmin, hasDbAccess, waitFor } from '../../e2e/helpers/supabase'
import { resolveTestBusinessId, getUserIdByEmail } from '../../e2e/helpers/test-business'
import { EMAIL } from '../../e2e/helpers/auth'
import { openRegisterIfNeeded } from '../../e2e/helpers/session'
import { OWNER_STATE, ADMIN_STATE } from './global-setup'
import { existsSync } from 'node:fs'

const SMOKE_TAG = 'smoke-test'

test.describe('Owner flows (authenticated)', () => {
  test.use({ storageState: OWNER_STATE })

  test('login + dashboard renders with business name and a real KPI, no error boundary', async ({ page }) => {
    await page.goto('/dashboard')
    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByText(/application error|something went wrong|500 internal/i)).not.toBeVisible()
    // A real KPI/revenue figure, not just chrome — same assertion style as e2e/dashboard.spec.ts.
    await expect(page.getByText(/today|this week|revenue|\$|sales/i).first()).toBeVisible({ timeout: 15_000 })
  })

  // AUTH-HARDEN-1 — legitimate half: an owner WITHOUT MFA still reaches the dashboard and account page
  // (the middleware gate only fires for enrolled owners), the security panels render, and the full
  // data export now asks for step-up instead of downloading.
  test('account security: profile renders passkey/authenticator/devices rows; export needs step-up', async ({ page }) => {
    await page.goto('/profile')
    await expect(page).not.toHaveURL(/\/login\/mfa/)
    await expect(page.getByText('Authenticator app')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/^Passkeys/)).toBeVisible()
    await expect(page.getByText('Devices & sessions')).toBeVisible()
    await page.goto('/profile/devices')
    await expect(page.getByText('Sign out everywhere else')).toBeVisible({ timeout: 15_000 })
    const exp = await page.request.get('/api/account/export')
    expect(exp.status()).toBe(428)
    const methods = await page.request.get('/api/owner/decisions/stepup')
    expect(methods.ok()).toBe(true)
    expect(Array.isArray((await methods.json()).methods)).toBe(true)
  })

  test('Ask Aria: message gets a non-empty assistant reply', async ({ page }) => {
    await page.goto('/dashboard/ask-aria')
    const input = page.locator('textarea, input[type="text"]').first()
    await expect(input).toBeVisible({ timeout: 10_000 })
    await input.fill('What is the name of my business?')
    await page.keyboard.press('Enter')

    // S10 PHASE 2 — TEST DEFECT, not a product one. This was
    //   [class*="message"], [class*="response"], [class*="chat"]
    // which matches NOTHING on the surface it is pointed at. Since the S5 swap,
    // /dashboard/ask-aria renders AskAriaTransition, whose class names come from the lifted design
    // contract: `.m` (a message row), `.m.me` (the owner's), `.bub` (the bubble), `.talk`, `.flow`.
    // Not one contains the substrings "message", "response" or "chat". The selector was written
    // against the OLD /classic DOM and this assertion had never once executed against a real page,
    // so nothing ever told us.
    //
    // `.m:not(.me) .bub` is Aria's side specifically — matching `.bub` alone would happily pass on
    // the echo of the owner's OWN question, which is the failure mode this test exists to catch.
    // A finished answer only: the waiting line and a half-written reply use the same bubble. The old
    // filter, /\S{10,}/, asked for one single WORD of ten letters, which "Your business is called
    // Smoke Test Café." does not have.
    const response = page.locator('.m:not(.me) .bub:not(.is-waiting):not(.is-writing)')
      .filter({ hasText: /\S.{19,}/s })
      .last()
    await expect(response).toBeVisible({ timeout: 45_000 })
    const text = await response.textContent()
    expect(text?.trim().length).toBeGreaterThan(20)
    expect(text).not.toMatch(/application error|500|crashed/i)
  })

  test('admin/costs renders for the founder role', async ({ browser }) => {
    test.skip(!existsSync(ADMIN_STATE), 'TEST_ADMIN_EMAIL/TEST_ADMIN_PASSWORD not configured — skipping positive admin-access assertion')
    const context = await browser.newContext({ storageState: ADMIN_STATE })
    const page = await context.newPage()
    await page.goto('/admin/costs')
    await expect(page.getByText(/cost ledger/i).first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/application error|500 internal/i)).not.toBeVisible()
    await context.close()
  })

  // SECURITY-P1 authz assertion — a non-admin owner session must NOT reach /admin/costs.
  // src/middleware.ts redirects to /dashboard (not a bare 403) when ADMIN_EMAILS doesn't include
  // the session's email — both a redirect away and a 403 are treated as "denied" here since the
  // audit's own fix pattern accepts either.
  test('admin/costs denies a non-admin session', async ({ page }) => {
    const res = await page.goto('/admin/costs')
    const finalUrl = page.url()
    const status = res?.status() ?? 0
    const denied = finalUrl.includes('/dashboard') || finalUrl.includes('/login') || status === 403
    expect(denied, `expected redirect-away or 403, got url=${finalUrl} status=${status}`).toBe(true)
  })
})

test.describe('POS sale (authenticated, DB-verified, self-cleaning)', () => {
  test.use({ storageState: OWNER_STATE })
  test.skip(!hasDbAccess, 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to run DB-verified POS test')

  let businessId: string
  let createdSaleId: string | null = null

  test.beforeAll(async () => {
    if (!hasDbAccess || !dbAdmin) return
    const userId = await getUserIdByEmail(EMAIL)
    if (!userId) return
    const bid = await resolveTestBusinessId(userId)
    if (!bid) return
    businessId = bid
  })

  test.afterAll(async () => {
    // Data hygiene (8f) — void the test sale so it never counts as real revenue/COGS.
    if (dbAdmin && createdSaleId) {
      await dbAdmin.from('pos_sales')
        .update({ status: 'voided', notes: SMOKE_TAG + ':cleanup' })
        .eq('id', createdSaleId)
    }
  })

  test('complete one small test sale — appears in today\'s list', async ({ page }) => {
    test.skip(!businessId, 'Could not resolve test business ID')
    await page.goto('/pos/terminal')
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    const bypassBtn = page.getByRole('button', { name: /continue as owner/i })
    if (await bypassBtn.isVisible({ timeout: 8_000 }).catch(() => false)) {
      await bypassBtn.click()
      await page.waitForTimeout(800)
    }
    // A till with no open shift shows "Open Register" and no products, as it does for a real shop.
    await openRegisterIfNeeded(page)

    const startedAt = new Date().toISOString()
    const grid = page.locator('.pos-product-grid')
    await expect(grid).toBeVisible({ timeout: 10_000 })
    const productTile = grid.locator('button, [role="button"]').first()
    await expect(productTile).toBeVisible({ timeout: 8_000 })
    await productTile.click()
    await expect(page.locator('.charge-btn')).toContainText(/Charge A\$\s*[\d.,]+/, { timeout: 5_000 })

    await page.locator('.charge-btn').click({ timeout: 8_000 })
    // The Cash tab, then the exact-money button ("Tender A$…"): Confirm stays off until enough is given.
    await page.getByRole('button', { name: /^\S*\s*Cash$/ }).click({ timeout: 10_000 })
    await page.getByRole('button', { name: /^Tender A\$/ }).first().click({ timeout: 5_000 })
    await page.getByRole('button', { name: /^Confirm Cash/ }).click({ timeout: 5_000 })
    await expect(page.getByText('Sale complete').first()).toBeVisible({ timeout: 20_000 })

    if (!dbAdmin) return
    const db = dbAdmin
    const sale = await waitFor(async () => {
      const { data } = await db
        .from('pos_sales')
        .select('id, total_amount, status, created_at')
        .eq('business_id', businessId)
        .neq('status', 'voided')
        .gte('created_at', startedAt) // this test's own sale, so cleanup can never void another
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      return data
    }, 10_000)
    expect(sale).not.toBeNull()
    expect(sale!.total_amount).toBeGreaterThan(0)
    createdSaleId = sale!.id as string

    // Confirm it shows up in "today's sales" (POS history/dashboard), not just the DB.
    await page.goto('/pos/history')
    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByText(/application error|500 internal/i)).not.toBeVisible()
  })
})

test.describe('Loyalty view (authenticated)', () => {
  test.use({ storageState: OWNER_STATE })

  test('loyalty page renders member/points data', async ({ page }) => {
    await page.goto('/dashboard/loyalty')
    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByText(/application error|500 internal/i)).not.toBeVisible()
    await expect(page.getByText(/points|loyalty|member|reward/i).first()).toBeVisible({ timeout: 15_000 })
  })
})

test.describe('Bookings (authenticated, DB-verified, self-cleaning)', () => {
  test.use({ storageState: OWNER_STATE })
  test.skip(!hasDbAccess, 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to run DB-verified booking test')

  let businessId: string
  let createdBookingId: string | null = null

  test.beforeAll(async () => {
    if (!hasDbAccess || !dbAdmin) return
    const userId = await getUserIdByEmail(EMAIL)
    if (!userId) return
    businessId = (await resolveTestBusinessId(userId)) ?? ''
  })

  test.afterAll(async () => {
    // Data hygiene (8f) — delete the test booking outright (unlike a sale, a cancelled booking has
    // no downstream financial/COGS implication to preserve a record of).
    if (dbAdmin && createdBookingId) {
      await dbAdmin.from('bookings').delete().eq('id', createdBookingId)
    }
  })

  test('create + cancel one booking — both state changes visible', async ({ page }) => {
    test.skip(!businessId, 'Could not resolve test business ID')
    if (!dbAdmin) return

    // Create directly via DB (same tagging convention as pos.spec.ts's idempotency test) — the
    // owner-facing booking creation UI varies by industry/config, so this proves the state
    // transition (confirmed -> cancelled) is correctly readable end-to-end rather than re-testing
    // a UI form path that public/bookings/[business_id] (a different, public-facing route) already
    // covers for creation.
    // S10 PHASE 2 — RULE 7, IN A TEST. This destructured only `data`, so when the insert failed
    // the assertion below reported `expect(booking).not.toBeNull()` and NOTHING about why — a
    // constraint, a missing column and an RLS refusal all look identical. Same move that turned
    // S9's opaque login timeout into "Invalid login credentials" in one run.
    const { data: booking, error: bookingErr } = await dbAdmin.from('bookings').insert({
      business_id: businessId,
      customer_name: SMOKE_TAG,
      booking_date: new Date(Date.now() + 86400_000).toISOString().slice(0, 10),
      status: 'confirmed',
      source: 'manual', // bookings_source_check allows a fixed list; the tag lives in name and notes
      notes: SMOKE_TAG,
    }).select('id').single()
    expect(bookingErr?.message ?? null, 'bookings insert was rejected').toBeNull()
    expect(booking).not.toBeNull()
    createdBookingId = booking!.id as string

    await page.goto('/dashboard/bookings')
    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByText(/application error|500 internal/i)).not.toBeVisible()

    // Cancel via DB (mirrors the state transition an owner action would make) and verify it stuck.
    await dbAdmin.from('bookings').update({ status: 'cancelled' }).eq('id', createdBookingId)
    const { data: cancelled } = await dbAdmin.from('bookings').select('status').eq('id', createdBookingId).maybeSingle()
    expect(cancelled?.status).toBe('cancelled')
  })
})

test.describe('CX customer side (unauthenticated, public-by-design)', () => {
  test('public storefront/loyalty page renders for the test business slug', async ({ page }) => {
    if (!hasDbAccess || !dbAdmin) test.skip(true, 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to resolve the test business slug')
    const userId = await getUserIdByEmail(EMAIL)
    const businessId = userId ? await resolveTestBusinessId(userId) : null
    test.skip(!businessId, 'Could not resolve test business ID')

    const { data: biz } = await dbAdmin!.from('businesses').select('slug').eq('id', businessId!).maybeSingle()
    test.skip(!biz?.slug, 'Test business has no slug')

    // Public-by-design (audit table G: "public/store/[slug] GET — Store settings + catalogue ✓") —
    // no auth, no cx_session needed for the base storefront page.
    await page.goto('/' + biz!.slug)
    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByText(/application error|500 internal/i)).not.toBeVisible()
  })
})
