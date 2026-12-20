# RUN-FIX-SECURITY-LEFTOVERS-1 — the "found but not fixed" list from FIX-AUTHZ-SWEEP-1

Branch `fix-security-leftovers-1` (worktree `/home/claude/wt/secleft`) off `main` @ `6e40788`.
**Not pushed** (coordinator merges). No DDL. Source list: `docs/aria/RUN-FIX-AUTHZ-SWEEP-1.md`
§ "Discovered — not fixed".

## Summary (read this first)

_Filled in at the end of the run._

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
