# RUN — AUTH-HARDEN-1 (passkeys + login hardening)

Founder approval: 19 Dec 2026 ("build passkeys and login hardening end to end with precision").
Branch: `main`, local commits only (coordinator pushes). Every Supabase fact below was read LIVE on
19 Dec 2026 via the Supabase docs search (MCP) — never from memory. Sources are named per fact.

## SUMMARY (top of log — written for someone who has been away all day)

**Phases done: 5 of 5** (each one commit, local only — not pushed). **Parked items:** session-list
DDL (P4), API-wide MFA gate, big-refund / payment-hold / business-export step-up (P3).

1. **Two dashboard switches before any of this does anything** (exact names from live Supabase docs):
   - Authentication → **Passkeys** → **Enable Passkey authentication**; **Relying Party ID = `ariaos.site`**
     (PERMANENT — changing it later kills every owner's passkey; the apex covers www and all
     subdomains); Display Name `Aria`; Origins `https://ariaos.site,https://www.ariaos.site`.
   - Authentication → **Multi-Factor** → App Authenticator (TOTP) must be enabled (Supabase's default is
     enabled — verify; if "Verification Disabled" is set, enrol/verify both fail and the panel says so).
   - Recommended (Pro): Authentication → **Sessions** → **Inactivity timeout** and **Time-box user
     sessions** (e.g. 7 days / 30 days). Not changed by code; your call.
2. **One DDL to approve** — `docs/aria/DDL-AUTH-HARDEN-1.sql` (two service-role-only functions over
   auth.sessions). Until applied, the devices page shows "seen" devices and per-device sign-out is off;
   "Sign out everywhere else" works today.
3. **supabase-js went 2.104.0 → 2.105.1** (minimum for passkeys). Latest (2.120.1) was rejected — it broke
   a typed insert. Full `tsc`/`build`/smoke could NOT run on this box (OOM): verified by scoped tsc over
   all 104 supabase-importing files + all 99 `.not(…'is',null)` files, and full vitest. **Run the full
   gates + `npm run test:smoke` before pushing.**

What owners get: optional authenticator app (enforced once on, with backup authenticators), passkey
sign-in, passkey/code step-up for money approvals + data export + staff bank-detail changes + access
grants + passkey removal (password only for owners with neither), a devices page, and a one-tap
"Not me" on the new-sign-in alert. Nothing was weakened: owners who turn nothing on see the same flows.

---

## Live facts this sprint rests on

| fact | source (read 19 Dec 2026) |
|---|---|
| TOTP: `mfa.enroll({factorType:'totp'})` → `totp.qr_code`, `totp.secret`; `mfa.challenge` + `mfa.verify` (or `challengeAndVerify`); `mfa.unenroll` | supabase.com/docs/guides/auth/auth-mfa/totp, /auth-mfa |
| A verified factor can only be unenrolled from an `aal2` session; the level drops to aal1 only after a refresh | /docs/guides/auth/auth-mfa (unenroll admonition) |
| JWT carries `aal` (`aal1`/`aal2`) and `amr` = `[{method,timestamp}]`, most recent first | /docs/guides/auth/auth-mfa FAQ, /docs/guides/auth/jwt-fields |
| No MFA recovery codes are documented for Supabase Auth | /docs/guides/auth/auth-mfa (searched "recovery codes" — none) |
| `getAuthenticatorAssuranceLevel` sets nextLevel `aal2` once ONE factor is `verified` | auth-js `GoTrueClient.js` (installed source) |
| Sign-out scopes: `global` (default), `local`, `others` | /docs/guides/auth/signout |
| Revoked sessions' access tokens stay valid until `exp` | /docs/guides/auth/signout (caution) |
| Time-box / inactivity timeout / single-session are Pro-plan Auth settings | /docs/guides/auth/sessions |

---

## PHASE 1 — TOTP MFA enrolment + challenge (opt-in, enforced once enrolled)

**files**
- `src/lib/auth/strong-auth.ts` (new) — pure rules: JWT claim reading, `sessionSatisfiesMfa`,
  `recentStrongAuth`, `allowedStepUpMethods`, `safeRedirectPath`.
- `src/lib/auth/strong-auth.test.ts` (new) — 19 tests.
- `src/middleware.ts` — `mfaRedirect()`: an owner with ≥1 **verified** factor whose session is not
  `aal2` (and was not a passkey sign-in) is sent to `/login/mfa?redirectTo=…`. Applied to `/admin`,
  every existing protected route, and (new matcher entries) `/owner/*` and `/profile` — for those two,
  only the MFA check is added; a signed-out visitor is passed through exactly as before.
- `src/middleware.mfa.test.ts` (new) — 6 behavioural tests against the real `middleware()`.
- `src/app/login/mfa/page.tsx` (new) — the second step. Open-redirect safe (`safeRedirectPath`).
- `src/components/security/MfaPanel.tsx` (new) + `src/app/profile/page.tsx` — Security → Authenticator
  app: turn on (QR + manual key), add backup authenticator(s), remove (requires a current code).
- `src/app/api/account/security/mfa-changed/route.ts` (new) + `src/lib/audit.ts` — the change lands in
  the owner's activity log as `security.mfa_changed`, with the count READ BACK from Supabase Auth.

**recovery path (not SMS-only):** SMS is never offered. Supabase has no recovery codes, so recovery is
(1) a backup authenticator (second phone or a password manager), (2) a passkey (P2), and (3) support:
founder verifies identity from the account email, then deletes the factor (Supabase dashboard →
Authentication → Users → user → MFA factors, or `auth.admin.mfa.deleteFactor`). The challenge page says
this in plain words and that Aria never asks for the code by phone/text/email.

**sweep:** `signInWithPassword` callers — 5 (AuthScene, StepUpSheet, community gate, community/me, staff
login). Only AuthScene is an owner sign-in to the dashboard; it needs no change because the middleware
catches every aal1 navigation (including the Google OAuth callback path → `/dashboard`). Staff login and
community are separate audiences — not gated (staff/customer accounts cannot enrol from /profile).

**mutation checks:** (a) `mfaRedirect` made a no-op (`verified >= 0 → return null`) → 2 of 6 middleware
tests red. (b) `sessionSatisfiesMfa` made to always return true → 5 tests red. Both restored; green.

**gates:** scoped tsc (10 files, `/tmp/tsconfig.ah1.json`) 0 · eslint 0 · vitest 30/30 · canon rail
`--working-tree` clean (5 new `error-not-read` hits fixed before commit) · full `tsc`/`npm run build`
**not run — the box OOM-kills a full tsc** (exit 137, measured) · smoke suite: see end of log.

**NOT done, and why**
- **`/api/*` is not MFA-gated.** Middleware only matches pages; a password-only session can still call
  JSON APIs directly. Sensitive APIs are covered by step-up (P3). Closing it fully means an aal check in
  the shared route wrappers (`withBusinessContext` / `resolveOwnerBusinessId`) — a cross-domain change
  to every route, parked for a dedicated sprint.
- The owner POS (`/pos`) is not gated — staff sign in there; out of scope.

---

## PHASE 2 — Passkeys (WebAuthn) via Supabase passkey auth

**Live facts (supabase.com/docs/guides/auth/passkeys, read 19 Dec 2026):** passkeys are
**EXPERIMENTAL** ("the API may change without notice"), need **`@supabase/supabase-js` ≥ v2.105.0**, and
an explicit opt-in `auth: { experimental: { passkey: true } }`. `registerPasskey()` needs a signed-in,
confirmed, non-anonymous user; `signInWithPasskey()` uses discoverable credentials (no email typed);
`passkey.list/update/delete`; admin `auth.admin.passkey.listPasskeys/deletePasskey`. Default max 10
passkeys per user (`GOTRUE_PASSKEY_MAX_PASSKEYS_PER_USER`, self-hosting page). SSO/anonymous users
cannot register. The amr method string for a passkey sign-in is **`"passkey"`** — not in the docs or the
auth-js `AMRMethods` list; read from Supabase Auth's server source
(`internal/models/factor.go` `PasskeyLogin.String()`, `internal/api/passkey_authentication.go`
issues with `models.PasskeyLogin`), raw.githubusercontent.com, 19 Dec 2026.

### ⚠ RELYING PARTY ID — `ariaos.site` — PERMANENT

The RP ID must be **`ariaos.site`** (the apex). WebAuthn lets an RP ID cover its own host **and every
subdomain**, so `ariaos.site` serves `https://ariaos.site`, `https://www.ariaos.site` and any future
`app.`/`owner.` subdomain. The docs: *"Changing the RP ID makes every existing passkey unusable for
sign-in"* — it cannot be changed later without every owner re-enrolling. It is set in the Supabase
dashboard, not in code; the code never sends an RP ID.

**Dependency bump — minimal, measured.** `^2.104.0 → ^2.105.1` (minor). `2.120.1` (latest) was tried
first and **rejected**: it broke `src/lib/community/cross-post.ts:134` (postgrest-js
`RejectExcessProperties` on a union insert) — a repo-wide typing change this box cannot fully measure
(full `tsc` is OOM-killed here). 2.105.1 has the exact documented API. Verification of the bump:
scoped `tsc` over **all 104 files importing `@supabase/*`** (4 batches) = 0 errors; postgrest-js
2.104→2.105.1 `.d.mts` diff = doc-comment changes + one added `.not(col,'is',null)` overload, so all
**99 files using `.not(…,'is',null)`** were typechecked too (4 batches) = 0 errors from the bump (3
errors seen are another worker's in-flight `scam_check` agent key, `src/lib/aria/agents.ts`/`router.ts`,
not this sprint). Full vitest: 2895/2896 — the 1 red is WALL 11 (`route-input-rule.test.ts`) naming four
other workers' routes, not this sprint's. `@supabase/ssr` 0.10.2 peer `^2.102.1` — satisfied.

**files**
- `package.json`, `package-lock.json` — supabase-js 2.105.1 (+ its own sub-packages).
- `src/lib/supabase.ts` — browser client opts in (`experimental.passkey`); the flag only unlocks the
  passkey methods (auth-js `assertPasskeyExperimentalEnabled`), nothing else changes.
- `src/lib/auth/passkey-client.ts` (new) — the ONE browser adapter: support check, register, sign in,
  list, plain-English errors, and `passkeyStepUpProof()` for P3 (throwaway, non-persisting client).
- `src/lib/auth/passkey-admin.ts` (new) — the ONE server adapter (admin list/delete; separate client
  so the shared `supabaseAdmin` is not put behind an experimental flag). `passkey_disabled` → 0
  passkeys (none can sign in either); any other error is surfaced, never read as "none".
- `src/lib/auth/step-up.ts` + `step-up-header.ts` (new) — server gate that VERIFIES the existing
  step-up token from `x-aria-stepup`; 428 `step_up_required` (same body the decisions route uses).
- `src/app/api/account/security/passkeys/route.ts` (new) — POST logs `security.passkey_changed` with
  the server-read count; DELETE removes the caller's own passkey **only with a fresh step-up**.
- `src/components/security/PasskeyPanel.tsx` (new), `src/app/profile/page.tsx` — Security → Passkeys.
- `src/components/auth/AuthScene.tsx` — "Sign in with a passkey" on the Sign-in tab (same
  `/api/auth/guard` rate limit first — not weakened); `src/app/login/mfa/page.tsx` — "Use a passkey
  instead".
- `src/components/owner-app/StepUpSheet.tsx` — optional `reason` prop (default text unchanged).

**mutation checks:** (a) DELETE's step-up check disabled → 2 of 6 route tests red. (b) every error
code treated as `passkey_disabled` → 1 of 3 adapter tests red. Restored; green.

**gates:** scoped tsc (17 files) 0 · eslint 0 · vitest (auth + route) 36/36 · full vitest 2895/2896
(1 pre-existing other-worker red) · canon rail clean.

**NOT done, and why**
- **Not exercised in a browser.** A WebAuthn ceremony needs a real authenticator and the dashboard
  toggle below; neither exists in this box. Mechanism proven at unit level only.
- **Direct passkey deletion is still possible with a stolen session.** Supabase exposes
  `passkey.delete` to the user's own access token; the app routes removal through the step-up route,
  but an attacker holding a live session could call Supabase directly. Supabase offers no setting to
  require aal2/step-up for it (none documented). Recorded, not fixable in app code.
- Passkey rename (`passkey.update`) — not built; the AAGUID-derived name is shown instead.

**FOUNDER — Supabase dashboard (exact names from the live docs):**
Authentication → **Passkeys** → turn on **Enable Passkey authentication**, then:
- **Relying Party Display Name**: `Aria`
- **Relying Party ID**: `ariaos.site`  ← permanent, see above
- **Relying Party Origins**: `https://ariaos.site,https://www.ariaos.site` (max 5; HTTPS required;
  add `http://localhost:3000` only on a dev project, never prod)
Until this is on, the Passkeys row shows "Passkeys are not switched on for Aria yet." and the
sign-in button reports the same; nothing else is affected.

---

## PHASE 3 — Step-up upgrade (strong auth when enrolled, password otherwise)

**The route was extended, not forked.** `api/owner/decisions/stepup` is still the only place a
step-up token is issued, and the token (60 s HMAC, `pos/manager-token.ts`) is unchanged.
- **GET** → `{ methods }` this account may use.
- **POST `{method:'passkey', access_token}`** — a fresh ceremony on a throwaway, non-persisting
  browser client; the server requires Supabase to accept the token (`getUser`), the SAME user id, and
  an amr `passkey` entry ≤ 10 min old; the proof session is then revoked (`admin.signOut(token,'local')`)
  pass or fail. A valid passkey for another account → 401, also revoked.
- **POST `{method:'totp'}`** — the sheet verifies a current code on the owner's own session
  (`mfa.challengeAndVerify`); the server requires `aal2` + a `totp` amr entry ≤ 10 min old.
- **POST `{password}`** — the original code path, byte-for-byte — **only when the account has no
  passkey and no verified authenticator**. Otherwise 403 `{error:'method_not_allowed', methods}`.
- Every success is logged as `security.step_up {method}` in the owner's activity log.
- **Decision under the standing table (two implementations):** if Supabase's passkey lookup errors
  (not `passkey_disabled`), the route falls back to the pre-P3 rule (TOTP if enrolled, else password)
  instead of 503-ing every money approval. An attacker cannot cause that lookup to fail; it is logged
  (`passkey_status_unknown: true`). Alternative (fail closed) recorded and rejected for availability.

**Sheet:** `StepUpSheet` (the one sheet, owner app) now offers passkey / code / password per GET;
default text unchanged for password-only owners. `useStepUp()` (new) wraps fetch: on 428 it opens the
sheet and retries once with `x-aria-stepup`; cancel returns the original 428 to the caller's path.

**Gates wired (all in-repo consumers changed in the same commit — RULE 20 consumer test):**
| action | route | consumer(s) |
|---|---|---|
| every `requires_stepup` decision (money decisions, "was this you?" sign-in card, export alarm card) | `owner/decisions` (unchanged — it already verifies the token) | DecisionSheet (owner app) |
| MFA change — remove a passkey | `account/security/passkeys` DELETE (P2) | PasskeyPanel |
| MFA change — remove an authenticator | Supabase requires aal2; panel demands a current code first | MfaPanel |
| full data export | `account/export` GET — checked BEFORE the 1/hour limit | dashboard/settings |
| staff bank details **changed** (BSB / account / name) | `staff/members/[id]` PATCH, `staff/[id]` PATCH | staff/[id] page, staff/payroll page |
| grant access / change a member's role | `owner/access` POST (DELETE/revoke deliberately not gated) | none in repo |

**sweep:** bank-field writers: 3 routes (`staff/route.ts` POST, `staff/[id]`, `staff/members/[id]`);
the two PATCHes gated; **POST (create) not gated** — a new record is not a change of payee. Export
routes: 10; 1 gated (see PARKED). Role writers: `owner/access` POST only (grep `.update({…role`).

**mutation checks:** (a) password always allowed → 5 red; (b) passkey proof accepts a `password`
amr → 1 red; (c) export gate removed → 1 red; (d) bank-change detector neutered → 2 red. Restored.

**gates:** scoped tsc (16 files) 0 · eslint 0 · vitest 54/54 in scope · canon rail clean (1 new
error-not-read on the staff select fixed — a DB error there now returns 500 instead of a misleading 404).
WALL 11: no new raw-body route from this sprint (stepup/staff/owner-access stay on the grandfather list,
unchanged reads).

**PARKED — with exact next steps**
- **Big refunds** — URGENT-free PARK (money + authorisation not spelled out). Refunds are done by STAFF
  on the POS under a manager PIN (`pos/sales/[id]/refund`, `pos/refund-unlinked`); an owner step-up there
  would stop cashiers. Needs a founder number for "big" and a decision on whether it pauses the refund
  (sale path is sacred) or raises an owner `requires_stepup` decision after the fact. Mechanism ready:
  `hasValidStepUp(req, userId)` + `useStepUp()`.
- **Payment-hold releases** — no hold exists yet (report plan #8 "Not built"). When it is built, its
  release route calls `hasValidStepUp` — two lines.
- **`/api/business/export`** — reached by plain `<a href>` downloads (TrialBanner, billing page) and is on
  the middleware's "owner must always reach their data" list. Gating it needs the links turned into a
  `useStepUp` fetch+blob download AND a founder call that a lapsed owner must step up to get their data.
- **Other 8 export routes** (payroll/BAS/timesheets/etc.) — watched by SCAM-5's export alarm already;
  not gated, to keep this phase inside the list the founder named.

---

## PHASE 4 — Devices / sessions page

**files:** `src/lib/security/sessions.ts` (+test), `src/app/api/account/security/sessions/route.ts`
(+test), `src/app/profile/devices/page.tsx` (new), `src/app/profile/page.tsx` (Devices row; `#password`
anchor), `docs/aria/DDL-AUTH-HARDEN-1.sql` (**PARKED DDL — not applied**).

- **Sign out everywhere else** — works now: server `signOut({ scope: 'others' })` on the caller's own
  session (docs: `others` terminates all but the current session), logged `security.signed_out_others`.
  The pre-existing "Sign out all devices" (global) and the password-change → `others` behaviour on
  /profile are untouched.
- **List** — live sessions need `public.aria_list_user_sessions` (DDL). Until it is applied the page shows
  the devices SCAM-3 has **seen** (audit_logs `auth.session_seen`, 90 days), labelled "seen", with no
  per-row button. "DDL not applied" (PGRST202/42883) is told apart from a real failure (→ 502, never an
  empty list).
- **Revoke one** — `public.aria_revoke_user_session` (DDL); 501 `not_enabled` until then; refuses the
  current session; acts only on the caller's own user id (never from the request). Deleting the
  auth.sessions row cascades to `auth.refresh_tokens` and `auth.mfa_amr_claims` (FKs read live), so the
  session cannot refresh; its access token lives until `exp` (≤ JWT expiry) — stated, per the docs.
- Not step-up gated on purpose: every action here is protective.

**PARKED DDL:** `docs/aria/DDL-AUTH-HARDEN-1.sql` — two SECURITY DEFINER functions, pinned
`search_path = ''`, EXECUTE revoked from public/anon/authenticated and granted to service_role only;
no token columns returned. RULE 10 verification queries are at the bottom of the file. Once applied the
page switches to live sessions with no code change.

**mutation checks:** (a) `scope:'others'` → `'global'` → 1 red; (b) `isRpcMissing` always true → 2 red.
**gates:** scoped tsc 0 · eslint 0 · vitest 10/10 · canon clean.
**NOT done:** per-session location (auth.sessions has an IP, no place; no third-party geo-IP by design).

---

## PHASE 5 — "Not me" on the new-device alert

**files:** `src/app/api/security/not-me/route.ts` (+test, validateOptionalBody — WALL 11 clean),
`src/components/owner-app/DecisionSheet.tsx` (red "Not me — sign out every other device" button on
`security_new_sign_in` cards; the confirm sheet for "yes it was me" now says so instead of "moves
money"), `src/app/profile/page.tsx` (`?not_me=1` banner, password form opened),
`src/lib/security/sign-in-watch.ts` (`SIGN_IN_ALERT_KIND` moved here; session-seen route re-exports it
— one constant, no drift).

One tap: (1) `signOut({ scope: 'others' })` on the owner's own session — every other device is out;
(2) the card is closed as `rejected` only if it is THIS business's PENDING sign-in card (`id` +
`business_id` + `kind` + `status` filters); (3) `security.not_me` logged; (4) the owner lands on
`/profile?not_me=1#password` with the password form open (a password change there already signs out
`others` again, SEC-H3). Owner-only (withBusinessContext). Not step-up gated — it only removes access.

**Honest limit:** signed-out devices keep a valid ACCESS token until it expires (Supabase docs:
"Access Tokens of revoked sessions remain valid until their expiry time") — at most the project's JWT
expiry (default 1 hour). They cannot refresh. The banner tells the owner to change the password and add
a passkey/authenticator, because signing out does not stop someone who knows the password.

**Card wording:** the existing SCAM-3 card text is unchanged (RULE 20: message wording is not this
sprint's to change). It still says "open Account security … Sign out all devices" — both still work;
the new button is the one-tap path. Suggest updating the copy to name "Not me" in a wording pass.

**mutation checks:** (a) scope `others` → `local` → 1 red; (b) `business_id` filter removed → 1 red.
**gates:** scoped tsc 0 · eslint 0 · vitest (security dirs) 140/140 · canon clean · full vitest
2934/2935 (the 1 red = WALL 11 naming 4 OTHER workers' routes: pos/audit-log, security/export-seen,
security/pause-check, security/scam-incident — not this sprint).

## RULE 13 — smoke suite
**Not run.** It needs `npm run build && npm run start` (a full build — this box OOM-kills a full `tsc`,
exit 137, measured), `.env.local` (absent here) and `TEST_USER_EMAIL/PASSWORD`. Added assertions:
- `tests/smoke/security-guards.spec.ts` — anonymous calls to not-me, sessions (GET/POST/DELETE),
  passkeys, mfa-changed and step-up (GET/POST) → 401/400.
- `tests/smoke/owner-flows.spec.ts` — an owner without MFA is NOT sent to /login/mfa; /profile shows the
  Passkeys / Authenticator app / Devices rows; /profile/devices renders; `/api/account/export` → 428;
  step-up GET returns a methods list.
**Must be run before this ships:** `npm run test:smoke` with the seeded fixture. No rate limit or
Turnstile gate was loosened or removed (passkey sign-in calls the same `/api/auth/guard` first).
