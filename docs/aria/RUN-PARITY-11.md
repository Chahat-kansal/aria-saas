# RUN-PARITY-11 — Connectors (I1, I2, I4, I6–I8, D8, E8)

Branch `parity-11-connectors` (worktree `/home/claude/wt/conn`). Autonomous run (RULE 20). Not pushed (common brief).

## SUMMARY — (filled in at the end of the run)

## PREFLIGHT (21 Dec 2026, live DB + code, read-only)

- **ddl-pack 09 IS APPLIED.** `pos_oauth_integrations` has `access_token_secret_id`, `refresh_token_secret_id`,
  `extra_secret_id`, `vault_saved_at`; `aria_connector_secret_put/_get/_drop` exist; `authenticated` and `anon`
  cannot execute them, `service_role` can (`has_function_privilege`, read live). No new DDL needed for this sprint.
- `pos_oauth_integrations`: UNIQUE(business_id, integration_key); status CHECK = pending | authorising |
  connected | revoked | error | token_expired. FK business → businesses ON DELETE CASCADE. 0 rows live.
- `audit_logs` (business_id, user_id nullable FK auth.users, action, resource_type, resource_id, metadata) —
  used for the one-row-per-connector-call audit. No action CHECK.
- `aria_autopilot_actions` — the existing approval gate; `createDecision()` (src/lib/decisions/createDecision.ts)
  is the canonical creator; `/api/owner/decisions` approve has an "EXECUTE HOOK" seam with no kind wired yet.
- Existing helpers reused (no 4th copy): `signOAuthState/verifyOAuthState` (signed-oauth-state.ts),
  `oauthRedirectUri` (oauth-redirect-uri.ts), `getConnectorTokens` (legacy encrypted-column fallback),
  `getSquareTokens`, `getSlackAccessToken`, `shopify_connections`, `parseAttachment` (PDF/CSV/XLSX → text),
  `getRevenueSnapshot`/`getRevenueForRange`, `executePOSTool('query_inventory')`, `createDecision`, `rateLimit`.
- Existing integration importers (Xero → `businesses.xero_*` plain columns, Square/Shopify/Slack) are left
  exactly as they are. The new vault connectors use their own keys (`conn_xero`, `conn_gmail`, …) so the legacy
  Xero `issueOAuthState('xero')` upsert can never clobber a vault connection.
- Per-tool permissions: no PARITY-10 table exists on main. Stored in `pos_oauth_integrations.config.tool_permissions`
  (jsonb, no schema change).

## PHASE 1 — Connector directory + vault + custom connector

SCOPE: catalog (13 cards: Xero, MYOB, Gmail, Google Calendar, Google Drive, Outlook/M365, Shopify, Square,
Deliveroo, Uber Eats, DoorDash, Slack, Custom MCP URL); OAuth (one callback, HMAC-signed state purpose
`connector:<key>`); Vault read/write/refresh/disconnect; per-tool permission model; SSRF-guarded MCP client for
custom servers; `GET /api/connectors`, `POST|PATCH|DELETE /api/connectors/[key]`, `GET /api/connectors/callback`;
Settings › Connections page (phone-first, 44px) + sidebar link + tab title.

NOT-SCOPE: the broker/tool calls (P2), Ask wiring (P3), Aria-as-MCP-server (P4), any change to the legacy
importers' own flows, the RLS tightening drafted (commented) in ddl-pack 09.

- **Honest states:** a connector is `needs_setup` until its env names are set; delivery platforms are
  `partner_only` (their order APIs are partner-gated) with no button; Square/Shopify/Slack link to their
  existing flows in Integrations.
- **DISCOVERED + FIXED (in domain):** `clearConnectorTokens()` (connector-tokens.ts, used by Slack disconnect)
  wrote `status: 'disconnected'`, which the CHECK rejects → the WHOLE update failed, error discarded → **Slack
  "Disconnect" left the token in place.** Now `'revoked'`, error thrown.
- **DISCOVERED, NOT FIXED (out of domain):** the same rejected `'disconnected'` status is written by
  `src/app/api/xero/disconnect/route.ts:31` and `src/app/api/pos/suppliers/integrations/route.ts:60` — both
  updates silently fail. Listed for the integrations owner.
- **Live proof (rolled-back DO block, real Vault):** put a secret for Sip, get it as Sip → value; get it as
  another business → `NULL`; plaintext in the row → 0; drop → 1 secret deleted; get after drop → `NULL`.
  Raised `ROLLBACK-PROOF got_a=PROOF-SECRET-p11 got_b=NULL plaintext_in_row=0 dropped=1 after_drop=NULL`.
- Tests: `connectors-p1.test.ts` 16 tests (cards, permissions, OAuth URL + Basic-auth exchange, vault never writes
  a token into the row, cross-business null, refresh write-back, disconnect, SSRF guard, Slack revoke).
- **Mutation checks:** (a) `saveConnection` writing the token into `access_token_encrypted` → 1 test red;
  (b) removing the write→ask clamp → 1 test red. Both restored, green.
- Sweep: `'disconnected'` writes to pos_oauth_integrations → 3 (1 fixed, 2 listed). Credential columns in any
  new response → 0 (`SAFE_CONNECTION_COLUMNS` only).
- Gates: scoped tsc (P1 file set, `tsconfig.p1.json`) 0 · full vitest 569/570 files green — the 1 red was WALL 11
  on the P4 MCP route (not in this commit), fixed before P4 · eslint clean · canon-rail pass.
  Full-repo tsc could not run: OOM-killed (137) twice while other agents' tsc runs held the memory.
