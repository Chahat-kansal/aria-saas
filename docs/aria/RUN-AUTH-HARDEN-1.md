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
