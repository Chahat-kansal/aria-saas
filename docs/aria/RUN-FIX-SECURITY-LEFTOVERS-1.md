# RUN-FIX-SECURITY-LEFTOVERS-1 — the "found but not fixed" list from FIX-AUTHZ-SWEEP-1

Branch `fix-security-leftovers-1` (worktree `/home/claude/wt/secleft`) off `main` @ `6e40788`.
**Not pushed** (coordinator merges). No DDL. Source list: `docs/aria/RUN-FIX-AUTHZ-SWEEP-1.md`
§ "Discovered — not fixed".

## Summary (read this first)

- **7 phases, 7 commits, 0 phases parked** (one route parked inside P7). The brief's six items are P1–P5
  and P7. **P6 was not in the brief.** I found it while building the item-6 rail and fixed it under the
  standing table.
- The three things to know:
  1. **OAuth CSRF is now closed on every social and integration connect flow.** Facebook/Google social
     callbacks now verify a signed, user-bound state (P1). Separately, **Shopify, Kounta and Lightspeed-X
     used `business_id:timestamp` as their only CSRF nonce**, and their callbacks have no session check. That
     nonce was guessable, so it is now 192 random bits (P6). A rail stops either shape coming back (P7).
  2. **Founder action, env vars (names only).** (a) `OAUTH_STATE_SECRET`: set a dedicated value in Vercel.
     The signed state falls back to `SUPABASE_SERVICE_ROLE_KEY` without it, which works but couples OAuth
     signing to the DB key. (b) **Check the TikTok developer portal's registered redirect URI equals
     `<NEXT_PUBLIC_APP_URL>/api/social/callback/tiktok`** (P2 made APP_URL the single source; it was SITE_URL
     on the authorize step). (c) Confirm `NEXT_PUBLIC_APP_URL` is set in Production. I could **not**
     verify any env var: the Vercel MCP returned 403 on listing this project's env, and no CLI is installed.
  3. **Any social/Shopify/Kounta/Lightspeed connect that is in flight at deploy** may fail once
     (`invalid_state`). The user clicks Connect again. Shopify/Kounta/Lightspeed pending rows keep their
     old token, so they still complete.
- Also: price-intelligence's built system prompt is never sent to the model (recorded, not fixed, P3);
  `recipes/ingredients` POST can tag an ingredient with another of the owner's own businesses (RLS
  blocks cross-tenant). This needs a human because the route has no in-repo consumer (P7).

**Gates on the final tree:** tsc 0 · vitest 501 files / 4202 tests · eslint 0 on every changed file · canon
rail pass after every commit · one-exit guard pass · provenance guard pass · `npm run build`: see the last line
of this log. **Pre-push hook: NOT run** (no push, by instruction). No DDL. No LLM call changed (RULE 11 n/a).

## Phases

### P1 — social/callback/facebook + social/callback/google: signed OAuth state

- **Bug:** both callbacks resolved the business from the session (oldest active business) and used
  `state` only as a return path (facebook) or not at all (google). Classic OAuth login-CSRF: an
  attacker completes the dance with THEIR Facebook Page / Google account, sends a signed-in owner the
  callback URL, and the owner's business gets the attacker's account attached (posts then go to the
  attacker's Page; Google reviews pulled from the attacker's listing).
- **Fix:** same pattern as `024e7bc` (`src/lib/integrations/signed-oauth-state.ts`).
  - Initiators `social/connect/facebook` + `social/connect/google` now require a session, resolve the
    same oldest-active owned business the callback used to resolve, and sign `state` for
    (business, user, purpose). Unauthenticated → `/login` (as `social/google/connect` does since 024e7bc).
  - Facebook's return path (`onboarding` | `dashboard`) now rides **inside the signed purpose**
    (`social_facebook:onboarding` / `social_facebook:dashboard`) — kept, not dropped (RULE 0); an
    unknown `return_to` normalises to `dashboard`, which is what the callback already did.
  - Google's purpose is `social_callback_google`, deliberately distinct from `social_google`
    (the `social/google/*` flow) so a state from one flow cannot be replayed into the other.
  - Callbacks verify the state against the current session **before the code exchange**, then
    ownership-check the signed business id (`id` + `user_id` + `is_active`) and write to that id.
- **Behaviour change, recorded:** an OAuth attempt in flight at deploy time fails once with
  `error=invalid_state` (the user clicks Connect again). The business that gets connected is still
  the oldest active one — same as before — but it is now fixed at initiation time.
- **Test:** `src/app/api/social/oauth-state-leftovers.test.ts` — 20 cases. Callbacks: no state /
  plain return-path state / bare business_id / other user / other flow / foreign business all refused
  with **no fetch**; own state proceeds; onboarding state verifies. Initiators: signed-out → login;
  minted state verifies for the user only and binds the return path.
- **Mutation:** callbacks reverted → **12 red**; initiators reverted → **5 red**. Restored → 20/20.
- **Sibling sweep:** every `src/app/api/**/callback/route.ts` (15). 11 use `verifyOAuthState` /
  `redeemOAuthState`. The other 4 (`lightspeed-x`, `shopify`, `kounta`, `square`) match the
  callback's `state` against a random `auth_state_token` stored on a pending row by their own
  initiator — the write lands on the business that minted the token, so an attacker can only attach
  an account to their own business. Not this bug class; not changed. Initiators: `social/connect/*`
  is the full set (3; tiktok was done in 024e7bc).
- **Gates:** tsc 0 · vitest 495 files / 4162 tests green · eslint (5 files) 0 · canon rail: see commit.
  Hook: not run (no push).

### P2 — TikTok: one redirect_uri for authorize and exchange

- **Bug:** `social/connect/tiktok` sent `NEXT_PUBLIC_SITE_URL` (else `https://www.ariaos.site`) as
  `redirect_uri`; `social/callback/tiktok` exchanged the code with `NEXT_PUBLIC_APP_URL`. OAuth
  requires byte-identical values, so any difference failed the exchange.
- **Fix:** new `src/lib/integrations/oauth-redirect-uri.ts` (`oauthRedirectUri(path)`), used by both.
  Precedence `NEXT_PUBLIC_APP_URL` → `NEXT_PUBLIC_SITE_URL` → `https://www.ariaos.site`, trailing
  slash stripped.
- **Decision (two plausible implementations):** SITE-first would preserve the authorize URL exactly;
  APP-first was taken because `.env.example` marks `NEXT_PUBLIC_APP_URL` **[REQUIRED]**, 77 call
  sites use it (every other social `redirect_uri` included) vs 4 for SITE_URL, and the previous run
  established this flow could never have completed (its callback never decoded the state), so there
  is no working behaviour to preserve. Revertible in one commit.
- **Env names NOT verified live:** the Vercel MCP `filter_project_envs` call returned **403
  forbidden** for this project/team, and no `vercel` CLI is installed here. Unverified — see founder
  action in the summary.
- **Test:** `src/app/api/social/tiktok-redirect-uri.test.ts` — drives BOTH real routes under 5 env
  combinations (both set and different, APP only, SITE only, neither, trailing slash) and asserts
  authorize `redirect_uri` === exchange `redirect_uri`. 6/6.
- **Mutation:** initiator reverted → **3 red**; callback reverted → **3 red**.
- **Sweep:** `redirect_uri` built from `NEXT_PUBLIC_SITE_URL` in any `src/app/api/**/route.ts` → **0**
  remaining.
- **Discovered, not fixed:** every `social/callback/*` route builds its OWN post-exchange redirects as
  `NEXT_PUBLIC_APP_URL ?? ''` + path; with APP_URL unset that is a relative URL and Next throws
  "URL is malformed" (500). Harmless if APP_URL is set in production (unverified, see above).
- **Gates:** tsc 0 · vitest 496 files / 4168 tests · eslint (4 files) 0 · canon rail: see commit.

### P3 — aria/price-intelligence: resolved business id for context + telemetry

- **Bug:** after the P3 (FIX-AUTHZ-SWEEP-1) ownership check, the route computed `resolvedBid` but
  still passed the RAW body `business_id` to `getBusinessContext()` and to `trackAICall`'s
  `businessId` — `undefined` whenever the client omits it (so the admin context read ran for no
  business, and the `aria_ai_calls` row had no business attribution).
- **Fix:** both now take `resolvedBid` (server-resolved, ownership-checked).
- **Finding, not fixed (recorded):** `_bizCtx` only feeds `getSystemPrompt()`, whose result
  `systemPrompt` is **never passed to `messages.create`** — the model never sees the business
  context at all. So FIX-AUTHZ-SWEEP-1's description "into the model prompt" overstated it: the
  foreign admin read was real, the prompt leak was not. Wiring the system prompt in would change an
  LLM call's input/cost (RULE 11) and the suggestion's wording — out of scope, left for a brain sprint.
- **RULE 11:** the request body sent to Anthropic is byte-identical before/after (same model,
  max_tokens 60, same user message, no system prompt) → **$/business/day unchanged**. No cost-model
  entry exists for this route; not added (no call changed).
- **Test:** `src/app/api/authz-sweep-p3.test.ts` + 1 case (business_id omitted → `getBusinessContext`
  and `trackAICall` both get the resolved id). 7/7.
- **Mutation:** `getBusinessContext(business_id)` restored → **1 red**; telemetry `businessId:
  business_id` restored → **1 red**.
- **Sweep:** routes that define a resolved id from `business_id ?? x` / `|| x` AND pass raw
  `business_id` to `getBusinessContext` / a `businessId:` field → **0** after the fix (53 files pass
  a variable named `business_id`, but in all of them it is the route's only/resolved id).
- **Gates:** tsc 0 · vitest 496 / 4169 · eslint 0 · canon rail: see commit.

### P4 — aria/bundle-builder: no sales figures in anonymous kiosk mode

- **Bug:** `GET /api/aria/bundle-builder?business_id=…` with no session (kiosk mode, admin client)
  returned `times_sold` — an internal sales metric — for any business to anyone.
- **Fix:** public branch's select no longer includes `times_sold`. Signed-in branch (`select('*')`)
  unchanged.
- **Consumer test (RULE 20):** the public branch's only consumer is
  `src/components/bundles/BundlesShelf.tsx` (rendered by `in-store/[business_id]/KioskClient.tsx`).
  It never read `times_sold` in **any** version (`git log` of the file: 1 commit, 0 references), so a
  cached kiosk bundle cannot break. `dashboard/bundles/page.tsx` reads `times_sold` but calls without
  `business_id` → signed-in branch → still gets it (asserted). Removal proceeds unattended.
- **Test:** `src/app/api/aria/bundle-builder/public-kiosk.test.ts` — the admin mock holds a full row and
  projects only the selected columns; anonymous response has no `times_sold`/`revenue_generated` and
  has every field BundlesShelf renders; signed-in response still has `times_sold`. 2/2.
- **Mutation:** `times_sold` restored to the public select → **1 red**.
- **Sweep:** sales-figure columns (`times_sold|revenue_generated|units_sold|total_sold|sales_count`)
  in any anonymous route (`api/public`, `api/cx`, `api/menu`) → **0**; the 15 other hits are on
  signed-in/cron routes already classified by FIX-AUTHZ-SWEEP-1.
- **Gates:** tsc 0 · vitest 497 / 4171 · eslint 0 · canon rail: see commit.

### P5 — community/report: the reported thread must belong to the business named

- **Bug:** anonymous `POST /api/community/report` inserted `{message_id, business_id}` as given — anyone
  could fill any business's moderation queue (read by `community/owner/block` and `dashboard/inbox`
  by `business_id`) with reports about threads that aren't theirs.
- **What `message_id` is (read, not assumed):** the only reporter, `community/market/[id]/page.tsx`,
  sends `message_id: chatId` = a **`marketplace_chats.id`**, and `business_id: listing.business_id`;
  `community/chats` creates that chat with the listing's `business_id`. Live DB (read-only):
  `community_message_reports.message_id` is `uuid`, **0 rows exist** (nothing historical to reconcile),
  `marketplace_chats` has `business_id uuid`. `git log -S` shows no other reporter, ever.
- **Fix:** malformed uuid → 404; `marketplace_chats` lookup on `id` + `business_id` (admin) → 404 if
  absent, 500 if the lookup errors. **Also (same file, RULE 7):** the insert's error was discarded, so a
  failed report still answered `{ok:true}` — now 500. Consumer test: the page ignores the response
  (`.catch(() => null)` then a thank-you alert), so no consumer changes behaviour on a status change.
- **Not changed:** the route stays on the ZOD-BOUNDARY grandfather list
  (`src/lib/api/route-input-grandfather.json`) — migrating its body read is out of scope.
- **Test:** `src/app/api/community/report/route.test.ts` — own thread → inserted; other business's
  thread / unknown thread / malformed id → 404 with **no insert**; missing fields → 400 (unchanged);
  insert error → 500. 6/6.
- **Mutation:** ownership lookup removed → **2 red**.
- **Sweep:** `src/app/api/community/**` routes that insert/upsert on the admin client with a body
  `business_id` AND another body `*_id` (message/post/listing/chat/comment/reel/stream) → **1** (this
  route). Heuristic; routes that bind the pair through a session member were not re-read.
- **Gates:** tsc 0 · vitest 498 / 4177 · eslint 0 · canon rail: see commit.

### P6 — shopify / kounta / lightspeed-x: unguessable OAuth state nonce  *(found by item 6's inventory — not in the brief)*

- **How found:** building item 6's OAuth-state rail meant inventorying every `state` an initiator under
  `src/app/api` mints (11 initiators). Three minted `${bid}:${Date.now()}` (lightspeed-x:
  `${bid}:${domainPrefix}:${Date.now()}`), stored it as `pos_oauth_integrations.auth_state_token`.
- **Why it matters:** those three callbacks have **no session check** — the stored-token match is their
  only binding, and they write to the business named in the state. Business ids are public (kiosk URLs
  carry them) and the only other component was a millisecond timestamp, so the "nonce" could be
  guessed for any business with a pending connect, attaching an attacker's Shopify store / Kounta /
  Lightspeed account to it. Not a bare business_id, but the same class with a weak salt.
- **Standing table:** "sweep finds more than predicted → fix in domain, list the rest". This is the
  sprint's own domain (OAuth state on API routes), the fix is one token, and it is wire-compatible, so
  fixed rather than parked.
- **Fix:** `Date.now()` → `randomBytes(24).toString('hex')` (192 bits). Hex contains no `:`, so each
  callback's `state.split(':')` parsing is unchanged; pending rows already in flight keep their old
  token and still match their own redirect. **No callback changed.**
- **Test:** `src/app/api/integrations/oauth-nonce.test.ts` — clock frozen; two connects mint different
  nonces; nonce part is 48 hex chars; `split(':')[0]` is still the business; the state sent to the
  provider equals the stored `auth_state_token`. 6/6.
- **Mutation:** `Date.now()` restored, per route → **2 red** each (shopify, kounta, lightspeed-x).
- **Sweep:** `state|nonce = \`…Date.now()…\`` anywhere in `src` → **0** remaining.
- **Not done (recorded):** these three initiators' `pos_oauth_integrations` upserts discard their error
  (RULE 7), and their callbacks still have no session binding (a stored random nonce is adequate CSRF
  protection; session binding would be defence in depth). Both out of scope.
- **Gates:** tsc 0 · vitest 499 / 4183 · eslint 0 · canon rail: see commit.

### P7 — rails: OAuth state from a business id; the three caller-supplied-business_id shapes

- **New:** `src/lib/api/authz-shape-rule.ts` (predicates, callable from tests, same pattern as
  `route-input-rule.ts`) + `src/lib/api/authz-shape-rule.test.ts` (13 tests: fixtures prove each predicate
  can go red, tree scans prove the real routes are clean AND that the scan saw something).
- **Rail 1 — OAuth state.** In any `src/app/api/**/route.ts` that builds an OAuth URL, every `state` sink
  (`searchParams.set|append('state', …)`, `?state=`/`&state=` concat or template, `state:` / shorthand
  `state,` keys, `auth_state_token:`) is resolved through its `const|let` definition (two hops). Fails if
  the state names a business (`business_id|businessId|bid|biz.id|ownedBiz.id|requestedBid`) and carries no
  `signOAuthState(` / `issueOAuthState(` / `randomBytes(` / `randomUUID(`. So it catches both the bare id
  (FIX-AUTHZ-SWEEP-1 P6) and the clock-salted id (P6 above). Real tree: **17 sinks in 15 files, 0 violations.**
  Not caught: a state minted in a helper in another file.
- **Rail 2 — bug shapes.** Using the sweep's handler segmentation and ownership-guard list
  (`/tmp/authzscripts/handlers.js`): every handler that contains `<supplied id> ?? getBid(`,
  `.eq(x ? 'id' : 'user_id'`, or `business_id ?? <rec>.business_id` must also contain a recognised
  ownership check. Real tree: 19 shaped handlers; **2 had no guard and were fixed here** (below), 1 is
  allowlisted with its reason, the rest are guarded. The allowlist can only shrink (a stale entry fails).
  Not caught: a guard applied to the WRONG variable in the same handler (the sweep's own honest limit).
- **Fixed so the rail could be strict (in domain, standing table):**
  - `aria/pos-insight` + `aria/pos-suggestions` — `body.business_id ?? getBid()` with no ownership check
    (classified "b: RLS-only" by the sweep; pos-insight goes on to the admin-backed
    `getBusinessContext`). Now `userCanUseBusiness` (owner or POS staff) on a supplied id → 404. **Consumer
    test:** every in-repo caller (`pos/page.tsx`, `pos/dashboard/page.tsx`, terminal) sends **no**
    `business_id`, so none is affected; only a request naming a business the user cannot use changes
    (empty result → 404). No LLM call changed. Test `src/app/api/aria/pos-guard.test.ts` 6/6; mutation per
    route → **1 red** each.
- **PARKED (allowlisted, reason in the test):** `recipes/ingredients` POST stores `business_id ??
  recipe.business_id` after `verifyRecipeOwner`. Live RLS `recipe_ingredients_owner` (ALL, qual = owned
  business, with_check null → qual applies to INSERT) rejects a foreign id, so no cross-tenant write;
  a same-owner mismatch (ingredient of recipe in business A tagged with the owner's business B) is
  possible. Binding it to `recipe.business_id` changes the route's response, and the route has **no
  in-repo consumer** to check — consumer test cannot pass unattended → parked.
- **Mutation checks against the REAL tree (each restored after):** integrations/connect `meta` state →
  bare `biz.id` → **1 red**; social/google/connect state → `business_id` → **1 red**; shopify nonce →
  `Date.now()` → **1 red**; pos-insight guard removed → **1 red**; agents/clv (ternary) guard removed →
  **1 red**; recipes/ingredients dropped from the allowlist (`?? rec.business_id` shape) → **1 red**.
  All 13 green on the first run, so the scan output was listed and read by hand to rule out a rail that
  saw nothing (17 sinks, each resolved correctly — e.g. `pos/integrations` `stateToken` →
  `crypto.randomBytes(32)`). One tightening came out of that: object-key sinks now capture to the first
  comma, so `auth_state_token: null, business_id: bid` on one line is not a false positive.
- **Not in the pre-push hook:** these run with `vitest`, which the hook already runs (`npm run test:unit`).
- **Gates:** tsc 0 · vitest 501 / 4202 · eslint 0 · canon rail: see commit.

## Final gates — `npm run build` NOT verified green here

- `npm run build` on the final tree (`38c315a`): **BUILD_EXIT=1 twice.** Both times the
  `Next.js build worker exited with code: null and signal: SIGKILL` (OOM kill). Attempt 1 ran beside another
  session's `tsc` (52% of this 7 GB box). Attempt 2 waited until that exited (7 GB free) and used heap
  4096. The background wrapper reported "exit code 0" for attempt 1. **That report is false; BUILD_EXIT is the
  evidence** (RULE 3a).
- This is the documented workspace limit in `docs/aria/RUN-BUILD-MEM-1.md`: the whole build does not fit
  as one process tree in this cloud workspace (cold type check ≈ 5.6 GB alone). The changes here are 13
  route/lib files of plain TypeScript, with no config, dependency or build-path change. The type check that
  `next build` runs passed separately: **`tsc --noEmit` = 0.**
- **Therefore: the Vercel build of the merge is the first real build of this branch.** Check it before
  calling the sprint done.
- Other hook gates run by hand (no push, so the hook itself did not run): canon-rail-guard pass ·
  one-exit guard pass (48 files) · provenance guard pass (22 call sites) · tsc 0 · vitest 501 / 4202.
