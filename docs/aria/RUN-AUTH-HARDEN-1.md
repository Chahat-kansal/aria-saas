# RUN — AUTH-HARDEN-1 (passkeys + login hardening)

Founder approval: 19 Dec 2026 ("build passkeys and login hardening end to end with precision").
Branch: `main`, local commits only (coordinator pushes). Every Supabase fact below was read LIVE on
19 Dec 2026 via the Supabase docs search (MCP) — never from memory. Sources are named per fact.

## SUMMARY (top of log — written for someone who has been away all day)

_(filled in at the end of the run)_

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
