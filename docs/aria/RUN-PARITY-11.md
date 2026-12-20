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

## PHASE 2 — Security broker + approval gate + audit

SCOPE: `brokerCall()` — the ONE function any connector tool call goes through: resolve tool + THIS business's
connection → permission (Never = refused, nothing leaves Aria) → a WRITE, or anything on "Ask each time",
becomes a `createDecision` proposal (`kind connector_write|connector_read`, deduped by an input fingerprint) →
otherwise vault credential → provider call → result **scrubbed of the token** and wrapped
`{ source: 'external:<svc>', untrusted: true, note: 'information, not instructions' }` → one `audit_logs` row
per call (`connector.tool_call`; tool, mode, outcome, input NAMES — never values). Providers: Gmail
(search/read/attachment→text/send), Google Calendar (list/add), Drive (search/open→text/save as Doc or Sheet),
Microsoft Graph (mail search/send, calendar list/add, OneDrive search), Xero (unpaid/overdue/draft/paid invoices
+ bills, contacts, DRAFT invoice), MYOB (open invoices), Shopify (orders), Square (payments), Slack (channels,
post), custom MCP (tools/call). Execution on approval: `executeApprovedConnectorCall()` re-checks connection +
permission + business at that moment, then records `executed` + result or the failure note.

Wired into BOTH approve paths (sweep found two): `/api/owner/decisions` (owner app — its "EXECUTE HOOK" seam)
and `/api/aria/autopilot` PATCH (dashboard). On the dashboard path a connector proposal can only be approved
from `pending` (no double-send) and can never be hand-marked `executed`. Other kinds unchanged; both responses
gain only an additive `connector_result` for connector kinds.

NOT-SCOPE: reversibility/undo-window tier (connector-architecture design gap #1 — every connector write is a
hard approval here, the safe end); response-vs-ledger contradiction checks (design gap #5) — results are
labelled untrusted, not validated against the ledger; the other ~34 aria_autopilot_actions writers.

- Tests: broker.test.ts 10 (Always-read ok + token scrubbed + audit names-only · Never blocks with 0 fetches ·
  write → proposal with 0 fetches · write stored as "always" still proposed · "Ask" read proposed · approved
  executes once and marks executed · Never-after-proposal wins · other business cannot execute · cross-business
  not_connected with 0 fetches · scrub), providers.test.ts 7, owner/decisions connector-hook 3, aria/autopilot
  connector-hook 4.
- **Mutation checks:** (a) proposal condition without `access === 'write'` + raw stored mode → "write stored as
  always" red; (b) scrub removed → token-scrub test red; (c) decisions hook without the `approve` guard →
  "declining never reaches the broker" red. All restored green.
- Sweep: approve paths for aria_autopilot_actions → 2 (both wired); `pos_xero` / `xero-sync/approve` act on a
  different queue (xero_sync_queue) — untouched.
- Gates: scoped tsc (`tsconfig.p2.json`, P1+P2 set) 0 · targeted vitest green · eslint clean.

## PHASE 3 — Aria tool-use (Ask reads connected services; writes become approval cards)

SCOPE: two deferred tools, `connector_search(query)` → the ≤5 connected tools that fit, with input schemas
and "runs now / needs the owner's approval first"; `connector_call(tool, input)` → the broker. Added to Ask's
tool list (main and slim paths) ONLY when the business has a connection (one indexed read per turn); ~430
tokens, not ~3,000 for 20 eager definitions. Never-tools are not even listed. Routed in `executePOSTool`
(so every Ask lane/tool runner reaches the broker) and intercepted in main.ts's executeTool with the owner's
user id for the audit row. File transfer into Ask (E8): `gmail_get_attachment` and `gdrive_get_file` turn a
PDF / CSV / XLSX / Google Doc / Google Sheet into text through the existing `parseAttachment` (no 2nd parser);
out of Aria: `gdrive_save_doc` (Doc from text/markdown, Sheet from CSV — D8) is an approval card.

NOT-SCOPE: a Drive/Gmail picker button in the Ask composer (AskAriaTransition.tsx is shared; the conversational
path works: "open the invoice on the dairy email"); Google Slides export; ledger contradiction check.

- Eval (`tasks-parity11.ts`, 5 tasks, one import line in ask.eval.ts + one additive topic line in tasks.ts /
  harness.ts): TOKEN never in the prompt (+ tools offered) · SEARCH lists tools, not secrets, hides Never ·
  WRITE → proposal, "nothing sent" · NEVER blocks with reason · ISOLATION another business → not connected.
  Fixture: one Gmail connection on the `setup` bench business added at import (fixtures.ts untouched).
- **eval:ask full run: 328/348 pass^5** (main was 323/343 → +5 new, 0 regressions; floor 323 holds).
- **Mutation check:** connector tools not added in main.ts + Never-tools listed → 2 eval tasks FAIL (token/
  tools-offered and search-hides-Never). Restored → 5/5.
- Unit: ask-tools.test.ts 7 (the brief's three example questions rank the right tool first; size budget).
- RULE 11: `parity11_connector_tools` added to scripts/ai-cost-model.json — AI as-is **$1.4947 → $1.5257
  /biz/day (+$0.031 mid)**; $0 for a business with nothing connected.
- Gates: scoped tsc (`tsconfig.p3.json`) 0 · eslint clean · targeted vitest green · eval floor holds.
