# RUN-FIX-AUTHZ-SWEEP-1 — caller-supplied business_id authorisation sweep

Branch `fix-authz-sweep-1` (worktree `/home/claude/wt/authz`) off `main` @ `36ff43f`. **Not pushed** (coordinator merges). No DDL.

## Summary (read this first)

- **6 phases, 6 commits, 0 parked.** 336 route files classified (330 that take a `business_id` from query/body/params, plus 6 OAuth callback/initiator files).
- **21 routes were class (c) — exploitable — and are fixed**, each with a behavioural test and a mutation check that went red.
- The three things to know:
  1. **The worst three:** `bookings/remind` let any signed-in user **text another business's customer**; `stripe/create-checkout` (additional business) let anyone **re-point another business's subscription row** at their own Stripe checkout; five `agents/*` GETs (CLV, flash-revenue, menu-engineering) returned **any business's data** via an admin lookup that matched on `id` alone.
  2. **Social OAuth state was the bare business_id** (Meta, Google Business ×2, TikTok) — OAuth CSRF could attach an attacker's account to an owner's business. Now a signed, user-bound, 15-minute state. **Ops note:** it is signed with `OAUTH_STATE_SECRET` if set, else `SUPABASE_SERVICE_ROLE_KEY`; set a dedicated `OAUTH_STATE_SECRET` in Vercel when convenient. Any OAuth attempt in flight at deploy time fails once (user clicks Connect again).
  3. The 6 routes named in the brief: only `bookings/availability-settings` was exploitable (fixed). `badge-counts` and `business-health-quick` are safe **because RLS on every table they read is owner-scoped — verified live**, not assumed. `loyalty/challenges` is customer-membership scoped, `pos/warehouse/replenish` and `integrations/basiq/callback` were already guarded.

## Method

1. `grep` of `src/app/api/**/route.ts` for a business id read from `searchParams` / body / destructured JSON / route params / formData → **330 files**.
2. Per-handler scan (`/tmp/authzscripts/handlers.js`): split each file into handlers; flag every handler that reads a supplied id and carries no recognised guard → **61 handlers**, every one read by hand.
3. Pattern sweeps across ALL routes for the bug shapes found: `X ?? getBid(...)` (13 hits), `.eq(x ? 'id' : 'user_id', …)` (5), `business_id ?? rec.business_id` (2), raw-`state` OAuth callbacks (15 callbacks reviewed).
4. Live DB checks (read-only): RLS policies on every table read by the (b) routes (all `businesses.user_id = auth.uid()`); every public table has RLS enabled; `user_active_business` now has an owner/POS-user `with_check` and **0 rows point at a business the user cannot use** (5 rows total) — so the ~360 local `getBid()` copies that trust that row are safe *today*.

**Honest limit:** for the 260 "guarded" files the classification is "every handler that reads a supplied id calls a recognised ownership check". I hand-read the 61 flagged handlers and every file matching the three bug shapes; I did not hand-read all 260 guarded files line by line, so a guard applied to the *wrong variable* in a file outside those patterns would not have been caught.

## Staff model

Fixes use the canonical `userCanUseBusiness()` (src/lib/auth/get-bid.ts: owner **or** `pos_users` member) so POS staff are never locked out. Exceptions, each matching the route's existing rule: `stripe/create-checkout` and the social OAuth connect/callbacks are **owner-only** (their sibling code already required `businesses.user_id`); warehouse supplier routes use the supplier's own business.

## Phases

### P1 — agents GET ternary bypass · `873ad70`
- clv, clv/customers, flash-revenue, menu-engineering/actions, menu-engineering/scores (+8 lines each).
- Sweep: `.eq(… ? 'id' : 'user_id'` across src/app/api → 5 hits, all fixed.
- Test `src/app/api/agents/authz-sweep.test.ts` 10/10 (admin mock returns a row for ANY id). Mutation: routes reverted → **5 red**.
- Gates: tsc 0 · vitest 4059→green · eslint 0 · canon pass. Hook: not run (no push).

### P2 — bookings · `9e01516`
- availability-settings GET (admin read), remind POST (admin read + **SMS**). Wording unchanged.
- Test `src/app/api/bookings/authz-sweep.test.ts` 4/4 (asserts sendSMS NOT called). Mutation → **2 red**.

### P3 — price-intelligence, supplier-ai-suggestions GET, social/media GET · `555f7d3`
- price-intelligence fed `getBusinessContext(<caller id>)` (admin) into the model prompt. No LLM call added/changed.
- Test `src/app/api/authz-sweep-p3.test.ts` 6/6. Mutation → **3 red** (price-intelligence's red confirms the leak path was live).

### P4 — warehouse/suppliers/[id] prices + send-order · `2ac9541`
- Body `business_id` ≠ supplier's business → 404; send-order's PO read/update now `.eq('business_id', supplier's)` (was by `po_id` alone — another business's PO could be marked sent).
- Test `src/app/api/warehouse/suppliers/[id]/authz-sweep.test.ts` 4/4. Mutation → **3 red**.
- Warehouse is a parked vertical; fixed anyway because the routes are live.

### P5 — stripe/create-checkout (additional business) · `4f534a2`
- Owner check before any Stripe call. Amounts, prices and the webhook unchanged. **Money-adjacent: review on merge.**
- Test `src/app/api/stripe/create-checkout/authz.test.ts` 2/2. Mutation → **1 red**.

### P6 — signed social OAuth state · `024e7bc`
- New `src/lib/integrations/signed-oauth-state.ts` (HMAC over business+user+purpose+expiry+nonce, fails closed).
- Initiators: `integrations/connect/[platform]`, `social/google/connect` (**had no session check**), `social/connect/tiktok` (unsigned JSON state).
- Callbacks: `integrations/{facebook,instagram,google}/callback`, `social/google/callback` (**had no session check**; RLS silently dropped the write and it still redirected `connected=google`), `social/callback/tiktok` (treated the JSON state as a business id — that flow could never have completed).
- Decision (two implementations): canonical `issueOAuthState()` was NOT used because it upserts a `pending` row into `pos_oauth_integrations`, which `/api/pos/suppliers/integrations` and `/api/pos/integrations` list raw — social connects would leave stray "integrations" on those screens. Stateless signed state avoids any table write. Revertible in one commit.
- Tests: helper 9/9, callbacks+initiators 23/23. Mutations: helper user-binding removed → **6 red**; callbacks reverted → **13 red**; initiators reverted → **6 red**.
- Canon rail first flagged 2 `supabase-error-not-read` on new lines → fixed (error read + logged) and the commit amended before any push.

## Discovered — not fixed (outside the brief or needs a human)

- **OAuth CSRF without a business_id**: `social/callback/facebook` and `social/callback/google` resolve the business from the session and use `state` only as a return path — same CSRF class (attacker's account attached to the victim's oldest business). Needs the same signed state; not done because no caller-supplied business_id is involved (out of this sweep's definition).
- `integrations/basiq/callback`: guarded by session + ownership; a true CSRF nonce needs the Basiq dashboard redirect changed to carry `?state=` (already documented in the file).
- `social/connect/tiktok` uses `NEXT_PUBLIC_SITE_URL` for redirect_uri while the callback exchanges with `NEXT_PUBLIC_APP_URL` — if they differ, TikTok rejects the exchange. Pre-existing, not touched.
- `aria/price-intelligence` calls `getBusinessContext(business_id)` with the raw body value, which is `undefined` when the client omits it (should be the resolved id). Pre-existing; now only reachable for an authorised id.
- `aria/bundle-builder` public kiosk mode returns `times_sold` (a sales metric) to anonymous callers.
- `community/report` accepts any business_id with a message_id without cross-checking (report-queue pollution only).
- `pos-insight` does `.single()` on the businesses lookup without checking the result (safe today because RLS returns no sales for a foreign id).
- The ~360 local `getBid()` copies trust `user_active_business`; safe only because of the uab RLS `with_check` (verified: 0 foreign rows). If that policy is ever loosened, all of them reopen.

## Full classification

Classes: **c** = was exploitable, fixed here · **a** = public/customer by design (membership, CX session, kiosk cookie, signature) · **b** = safe: user's RLS client only, no admin client/cache on that path · **guarded** = ownership check precedes admin use · **cron** / **admin** = secret- or admin-gated.

Counts: c 21 · guarded 260 · a 35 · b 12 · cron 6 · admin 2 = 336.

| route (src/app/api/…) | class | basis | fix |
|---|---|---|---|
| admin/ai-costs/route.ts | admin | isAdminEmail gate |  |
| agents/clv/customers/route.ts | c | same ternary bypass | FIXED P1 873ad70 |
| agents/clv/route.ts | c | admin lookup .eq(business_id ? id : user_id) — any id | FIXED P1 873ad70 |
| agents/clv/trigger/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| agents/flash-revenue/route.ts | c | GET ternary bypass (POST was guarded) | FIXED P1 873ad70 |
| agents/menu-engineering/actions/route.ts | c | GET ternary bypass (POST was guarded) | FIXED P1 873ad70 |
| agents/menu-engineering/reset/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| agents/menu-engineering/scores/route.ts | c | same ternary bypass | FIXED P1 873ad70 |
| aria/action-feedback/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/actions/route.ts | guarded | every handler reading a supplied id carries ownsBusiness (admin client after check) |  |
| aria/activity-narrative/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/badge-counts/route.ts | b | RLS client only, no cache; RLS on all 7 tables is businesses.user_id = auth.uid() (verified live) |  |
| aria/bom-suggest/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/briefing/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/bundle-builder/route.ts | a | public kiosk mode returns ACTIVE bundles only (note: includes times_sold) |  |
| aria/business-brain/route.ts | b | RLS client only |  |
| aria/business-health-quick/route.ts | b | RLS client only, no cache; RLS owner-scoped (verified live) |  |
| aria/cash-commentary/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/chat/route.ts | b | RLS client only |  |
| aria/cohort-retention/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/command/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/competitive-brief/route.ts | guarded | every handler reading a supplied id carries withBusinessContext (admin client after check) |  |
| aria/competitor-alerts/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/competitor-businesses/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/competitor-opportunities/route.ts | guarded | rejects a supplied id; withBusinessContext |  |
| aria/competitor-prices/auto-adjust/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/competitor-prices/history/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/competitor-watches/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/competitors/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/custom-features/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/data-quality/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/explain-metric/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/first-insight/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/generate-purchase-orders/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/generate-quote/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/grn-assist/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/hypotheses/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/influencer/generate/route.ts | admin | isAdminEmail gate (platform marketing by design) |  |
| aria/menu-optimisation/route.ts | guarded | every handler reading a supplied id carries withBusinessContext (admin client after check) |  |
| aria/missed-demand-analysis/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/nps/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/outcomes/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/page-insight/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/pending-actions/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/plan/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/pos-insight/route.ts | b | RLS reads; a foreign id sees 0 sales and returns before getBusinessContext |  |
| aria/pos-suggestions/route.ts | b | RLS reads only |  |
| aria/price-intelligence/route.ts | c | body business_id -> getBusinessContext (admin) -> model prompt | FIXED P3 555f7d3 |
| aria/process-user-task/route.ts | cron | x-cron-secret header, fail-closed (internal worker; trusted caller supplies business_id) |  |
| aria/profit-analysis/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/promotions/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/recipe-cost-optimiser/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/recipe-scale/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/review-request/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/review-stats/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/reviews/reputation/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/reviews/route.ts | guarded | local getBid(hint) checks user_id |  |
| aria/slow-day-analysis/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/social-intelligence/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/social-learning/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/staff-profitability/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/staff-talk/route.ts | guarded | every handler reading a supplied id carries is resolved server-side |  |
| aria/studio/influencer-video/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/supplier-ai-suggestions/route.ts | c | GET admin read with ?business_id (PATCH was guarded) | FIXED P3 555f7d3 |
| aria/sync-reviews/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/upload/route.ts | guarded | every handler reading a supplied id carries withBusinessContext |  |
| aria/warehouse-intelligence/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/weekly-order/[id]/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/weekly-order/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/winback-automations/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/winback-sequence/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/winback/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| aria/wins/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/works/plan/[id]/approve/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/works/plan/[id]/run/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/works/plan/route.ts | guarded | every handler reading a supplied id carries eq |  |
| aria/works/plans/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| billing/reels-usage/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| bookings/availability-settings/route.ts | c | GET admin read with ?business_id | FIXED P2 9e01516 |
| bookings/availability/route.ts | a | public booking page slot computation |  |
| bookings/public/route.ts | a | public booking create, rate-limited |  |
| bookings/remind/route.ts | c | admin booking read + SMS to any business customer | FIXED P2 9e01516 |
| bookings/route.ts | guarded | local verifyBiz (businesses.user_id) on every handler |  |
| business-features/route.ts | guarded | every handler reading a supplied id carries eq |  |
| business/export/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| campaigns/route.ts | guarded | every handler reading a supplied id carries eq |  |
| community/block/route.ts | a | customer member acting on a target business |  |
| community/dm/route.ts | a | member-scoped DM thread |  |
| community/feed/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| community/follows/route.ts | a | member-scoped follow |  |
| community/live/[id]/chat/route.ts | a | public live chat |  |
| community/posts/route.ts | guarded | local verifyBiz |  |
| community/reels/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| community/report/route.ts | a | anonymous abuse report insert (business_id not cross-checked against message — pollution only) |  |
| competitor-alerts/route.ts | guarded | every handler reading a supplied id carries eq |  |
| competitor-snapshots/route.ts | guarded | every handler reading a supplied id carries eq |  |
| compliance/bas/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| compliance/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| cron/booking-reminders/route.ts | cron | cron-secret auth |  |
| cron/council-session/route.ts | cron | cron-secret auth |  |
| cron/memory-extract/route.ts | cron | cron-secret auth |  |
| cron/standing-jobs-scan/route.ts | cron | cron-secret auth |  |
| cron/trial-warnings/route.ts | cron | cron-secret auth |  |
| customers/import-map/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| customers/import-run/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| customers/import/square/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| customers/merge/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| customers/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| customers/segment/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| customers/segments/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| customers/winback/launch/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| dashboard/stats/route.ts | guarded | every handler reading a supplied id carries eq |  |
| documents/generate/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess (admin client after check) |  |
| hub/click/route.ts | a | public click analytics insert |  |
| import/csv/route.ts | guarded | every handler reading a supplied id carries eq |  |
| integrations/basiq/callback/route.ts | guarded | session + verifyBusinessAccess; basiq_user_id from DB. Residual: no CSRF nonce (needs Basiq dashboard redirect change) — impact limited to syncing the victim's OWN accounts |  |
| integrations/basiq/disconnect/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/basiq/status/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/basiq/sync-transactions/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/basiq/sync/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/connect/[platform] | c | bare business_id as OAuth state (CSRF) | FIXED P6 024e7bc |
| integrations/connect/[platform]/route.ts | guarded | every handler reading a supplied id carries eq |  |
| integrations/facebook/callback | c | state = bare business_id (OAuth CSRF) | FIXED P6 024e7bc |
| integrations/google/callback | c | state = bare business_id (OAuth CSRF) | FIXED P6 024e7bc |
| integrations/instagram/callback | c | state = bare business_id (OAuth CSRF); no initiator in repo | FIXED P6 024e7bc |
| integrations/lightspeed/import-products/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/shopify/import-products/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/slack/channel/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/slack/connect/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess |  |
| integrations/slack/disconnect/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/slack/send/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/slack/status/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/square/disconnect/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/square/import-products/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/square/sync/route.ts | guarded | every handler reading a supplied id carries eq |  |
| integrations/xero/auto-sync/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| integrations/xero/connect/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess |  |
| integrations/xero/status/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| intelligence-events/patterns/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| intelligence-events/route.ts | guarded | every handler reading a supplied id carries eq |  |
| intelligence-events/stats/route.ts | guarded | every handler reading a supplied id carries eq |  |
| invoices/draft-ai/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| invoices/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| loyalty/account/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| loyalty/aria-insight/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| loyalty/auth/route.ts | a | loyalty identity/membership scoped |  |
| loyalty/birthday-check/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| loyalty/challenges/route.ts | a | customer GET scoped by getLoyaltyMembership(cookie identity); owner POST uses server-resolved bid |  |
| loyalty/customers/top/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| loyalty/dashboard/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| loyalty/membership/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| loyalty/offers-feed/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| loyalty/preload/load/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| loyalty/preload/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| loyalty/redeem/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| loyalty/referral-link/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| loyalty/stats/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| loyalty/tier-perks/route.ts | a | customer view via membership; owner view server-resolved |  |
| loyalty/transactions/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| loyalty/wallet-pass/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| loyalty/whatsapp/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| market-prices/results/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| market-prices/scan/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| marketing/aria-generate/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| marketing/audience-counts/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| marketing/campaigns/route.ts | guarded | server-resolved uab (uab RLS with_check = owner/POS user, 0 foreign rows live) |  |
| marketing/templates/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| owner/access/route.ts | guarded | helper false-positive; handlers guarded |  |
| owner/ask/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess |  |
| owner/decisions/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess (admin client after check) |  |
| owner/jobs/[id]/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess (admin client after check) |  |
| owner/jobs/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess (admin client after check) |  |
| owner/push/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess (admin client after check) |  |
| owner/today/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess |  |
| pos/ad-impressions/route.ts | a | public active ad rotation / impression insert |  |
| pos/canopy-pin/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess |  |
| pos/commission-rules/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/commissions/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/customer-greet/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| pos/customers/[id]/activity/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| pos/customers/insight/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/customers/performance/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/customers/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess |  |
| pos/customers/sms-draft/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/customers/sms/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/email-receipt/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/expiry-alerts/route.ts | guarded | every handler reading a supplied id carries withBusinessContext (admin client after check) |  |
| pos/expiry/alerts/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/expiry/batches/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/image-credits/purchase/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/image-credits/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/import/barcode-lookup/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/import/map-columns/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/kds/tickets/[id]/bump/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/kds/tickets/[id]/recall/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/manager-override/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| pos/missed-demand/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/mobile-session/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/online-orders/aria-upsell/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/orders/market-prices/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/outlet-transfers/route.ts | guarded | every handler reading a supplied id carries verifyBusinessAccess (admin client after check) |  |
| pos/product-batches/[id]/decrement/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| pos/product-batches/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/products/generate-image/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/products/quick-create/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/products/scan/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/promotions/route.ts | b | server-resolved bid; RLS |  |
| pos/recipes/import/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| pos/recipes/route.ts | guarded | every handler reading a supplied id carries withBusinessContext (admin client after check) |  |
| pos/refresh-product-images/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/sale-payments/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/sync-offline/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/tables/[id]/clear/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/tables/[id]/seat/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/users/[id]/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/users/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/users/verify-override/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/users/verify-pin/route.ts | guarded | every handler reading a supplied id carries eq |  |
| pos/warehouse/replenish/route.ts | guarded | verifyBusinessAccess on the resolved id |  |
| public/cx/[slug]/wallet-pass/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| public/instore/config/route.ts | a | public kiosk config |  |
| public/instore/help/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| public/instore/loyalty/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| public/instore/recipe/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| public/kiosk/loyalty-scan/route.ts | a | kiosk code lookup, rate-limited |  |
| public/loyalty/[business_id]/balance/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| public/place-order/[business_id]/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| public/scan-and-go/cart/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| public/scan-and-go/finish/route.ts | a | customer/public surface (membership/session/kiosk/signature scoped) |  |
| recipes/add-to-products/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| recipes/compare/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| recipes/import/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| recipes/ingredients/route.ts | b | recipe ownership verified; insert on RLS client |  |
| recipes/route.ts | guarded | every handler reading a supplied id carries eq |  |
| recipes/training/route.ts | guarded | every handler reading a supplied id carries eq |  |
| recipes/waste-impact/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| recipes/waste/route.ts | guarded | every handler reading a supplied id carries eq |  |
| reels/ai-edit/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reels/captions/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reels/ideas/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reels/publish-marketer/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reels/publish-social/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reels/render/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reels/v2v/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reports/weekly-aggregate/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reports/weekly-generate/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reports/weekly-goal/route.ts | guarded | every handler reading a supplied id carries eq |  |
| reports/weekly-html/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reports/weekly-records/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reviews/analytics/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| reviews/route.ts | guarded | every handler reading a supplied id carries eq |  |
| scheduled-reports/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| security/export-seen/route.ts | b | RLS client only |  |
| seo/competitor-analysis/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| seo/competitors/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| seo/crawl/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| seo/keyword-suggestions/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| seo/keyword-tracking/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| seo/keywords/route.ts | guarded | every handler reading a supplied id carries eq |  |
| seo/local-scan/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| seo/local/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| seo/local/scan/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| seo/recommendations/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| seo/technical-audit/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| services/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| share-links/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| social/approve/route.ts | guarded | every handler reading a supplied id carries eq |  |
| social/asset-library/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| social/callback/tiktok | c | state = bare business_id (never matched connect’s format) | FIXED P6 024e7bc |
| social/community-analytics/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| social/connect/tiktok/route.ts | c | no ownership check; unsigned state | FIXED P6 024e7bc |
| social/connections/route.ts | guarded | every handler reading a supplied id carries eq |  |
| social/google/callback | c | state = bare business_id, no session check | FIXED P6 024e7bc |
| social/google/connect/route.ts | c | no session; bare business_id as OAuth state | FIXED P6 024e7bc |
| social/growth-post/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| social/media/route.ts | c | GET admin read with ?business_id (POST was guarded) | FIXED P3 555f7d3 |
| social/owner-request/route.ts | guarded | every handler reading a supplied id carries eq |  |
| social/posts/route.ts | guarded | every handler reading a supplied id carries eq |  |
| social/preferences/route.ts | guarded | every handler reading a supplied id carries eq |  |
| social/reel-billing/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| social/reels-addon/route.ts | b | GET on RLS client; POST guarded |  |
| social/scheduler/analyze/route.ts | guarded | every handler reading a supplied id carries eq |  |
| social/scheduler/best-times/route.ts | guarded | every handler reading a supplied id carries eq |  |
| social/token-status/route.ts | b | RLS client (social_connections owner-scoped) |  |
| social/video-status/route.ts | guarded | every handler reading a supplied id carries eq |  |
| staff/invite/resend/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| staff/leave/balances/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| staff/members/[id]/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| staff/route.ts | guarded | local verifyBiz |  |
| stripe/create-checkout/route.ts | c | unverified business_id into checkout metadata -> webhook upserts business_subscriptions | FIXED P5 4f534a2 |
| stripe/portal/route.ts | guarded | every handler reading a supplied id carries eq |  |
| stripe/route.ts | guarded | every handler reading a supplied id carries eq |  |
| stripe/webhook/route.ts | a | Stripe-signed webhook |  |
| suppliers/compare/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| suppliers/price-lists/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| visa/delete-all-data/route.ts | guarded | every handler reading a supplied id carries eq |  |
| visa/export-data/route.ts | guarded | every handler reading a supplied id carries eq |  |
| visa/file-key/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/ai-order-suggestions/route.ts | guarded | local verifyBiz |  |
| warehouse/assembly/route.ts | guarded | every handler reading a supplied id carries verifyOwnership |  |
| warehouse/bom/route.ts | guarded | every handler reading a supplied id carries verifyOwnership |  |
| warehouse/cycle-count/generate/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/cycle-count/submit/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/delivery-schedule/route.ts | guarded | local verifyBiz |  |
| warehouse/despatch/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/full-stocktake/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/grn/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/item-locations/route.ts | guarded | eq user_id check |  |
| warehouse/kpis/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/landed-costs/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/locations/bulk/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/locations/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/lots/route.ts | guarded | local getBid(bid) checks user_id |  |
| warehouse/lpn/route.ts | guarded | every handler reading a supplied id carries verifyOwnership |  |
| warehouse/pick-allocation/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/pick-lists/[id]/complete/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/pick-lists/[id]/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/pick-lists/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/purchase-orders/[id]/receive/route.ts | guarded | local verifyBiz |  |
| warehouse/purchase-orders/create/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/purchase-orders/receive/route.ts | guarded | local verifyBiz |  |
| warehouse/purchase-orders/route.ts | guarded | local verifyBiz |  |
| warehouse/purchase-orders/send/route.ts | guarded | local verifyBiz |  |
| warehouse/quarantine/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/returns/route.ts | guarded | every handler reading a supplied id carries verifyOwnership |  |
| warehouse/serials/route.ts | guarded | every handler reading a supplied id carries verifyOwnership |  |
| warehouse/stock/adjust/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/stock/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/suppliers/[id]/prices/route.ts | c | body business_id written via admin after supplier check | FIXED P4 2ac9541 |
| warehouse/suppliers/[id]/route.ts | b | RLS client only |  |
| warehouse/suppliers/[id]/send-order/route.ts | c | body business_id written; PO read/updated by po_id alone | FIXED P4 2ac9541 |
| warehouse/suppliers/route.ts | guarded | local verifyBiz |  |
| warehouse/transfer/route.ts | guarded | every handler reading a supplied id carries eq |  |
| warehouse/uom/route.ts | guarded | every handler reading a supplied id carries eq |  |
| wholesale/aria-intelligence/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
| wholesale/orders/route.ts | guarded | every handler reading a supplied id carries eq (admin client after check) |  |
