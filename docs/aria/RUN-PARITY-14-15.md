# RUN-PARITY-14-15 — phone tools, widgets, admin remainder & browser helper

Branch `parity-14-15-phone` (worktree `/home/claude/wt/phone`), from `main` @ `1ae9b49`.
Autonomous run (RULE 20). **Not pushed** — the coordinator merges and pushes (RULE 21 one-push).
`npm run build` was **not run** (sandbox too small; per the common brief) — the build gate is owed by whoever pushes.

## SUMMARY

**3 of 3 phases done, 0 parked as phases** (3 sub-items parked inside them — deletion policy, a storage limit, an out-of-domain route note). Commits on
`parity-14-15-phone`: P1 `093b5da` · P2 `66830ee` · P3 (this commit). **Not pushed. `npm run build` NOT run** (sandbox) — owed by the pusher.
Final tree: tsc 0 · vitest **591 files / 5,271 tests green** · eval:ask floor held, **9/9 new tasks pass** · eslint 0 on changed files · canon rail pass.

**The three things to know:**
1. **The owner app is now a real phone app.** Install it from `/owner/<slug>` (Android: an Install card; iPhone: Share → Add to Home Screen). Long-press the icon
   → "Today so far" (takings vs a typical same weekday by this time), Ask, Decisions. Share a photo/PDF from the phone into Ask (Android/Chrome — iOS has no web
   share-target). Late staff get a drafted text the owner sends from **their own** Messages; deliveries go into **their own** Calendar. Nothing is sent by Aria.
2. **Admin:** Settings → **Aria capabilities** (switch off web search / premium voice / connected services / documents / share links / supplier helper — each is
   gated where the work happens, proven by the eval), default "Quick / Think it through" per role, keep-periods, and **Download everything** (background zip of 33
   tables, one business only, no secrets). Settings → **Security check** (2-step sign-in, devices, team, connections, share links, exports — unknown when unreadable).
   **Retention removal is NOT switched on** — saving a keep-period records the choice only (deletion policy parked for you).
3. **Supplier website helper** (Settings → Supplier websites): fills a supplier's website cart from an order you already approved, then **stops before checkout**
   and hands you a live view to finish. Off by default; inert until you add a remote browser key. Passwords go only into the vault, typed into a form, never chat.

**Switch on (env names only):** `BROWSERBASE_API_KEY` (+ optional `BROWSERBASE_PROJECT_ID`) **or** `STEEL_API_KEY` (optional `ARIA_BROWSER_PROVIDER`) for the
supplier helper — then turn "Supplier website helper" on in Aria capabilities. Push already needs `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `NEXT_PUBLIC_VAPID_PUBLIC_KEY`
(unchanged). `ARIA_RETENTION_PURGE=on` + a dispatcher line only if you approve the deletion policy (see P2 PARKED 1).

---

## PREFLIGHT (live, 21 Dec 2026 — read, not assumed)

| thing | live state |
|---|---|
| already done elsewhere | PARITY-15A (merged in main) did P4 usage/spend, Q1 ⌘K, Q2 shortcut sheet, Q3 live regions, Q5 reduce motion. **Not redone.** |
| owner app | `/owner/[slug]` (Today, Decisions, Jobs, Aria). `public/owner-sw.js` (scope `/owner/`) already does push (PH-4) + offline GET cache for 3 APIs (PH-5) — but was registered ONLY when the owner enabled push, so install/offline needed a worker that usually was not running. Owner app had NO manifest of its own (inherited the dashboard's). |
| web push | **already built**: `push_subscriptions` table, `/api/owner/push`, `PushOptIn`, `notifyOwner` (VAPID, inert without keys, quiet hours). Reused unchanged. |
| file library | `aria_tenant_files` + private `aria-files` bucket + `saveAttachment` (PARITY-FEAT-1) and Ask's `?attach=<id>` re-attach. Reused for share-target. |
| capability storage | no table. `agent_settings` (PK business_id+agent_type, `agent_type` free text) already hosts a non-agent row (`owner_channels`, enabled=false). Reused the same pattern: `owner_capabilities`. |
| retention + export | `aria_privacy_settings.{chat,files,evidence}_retention_days` + CHECK (30/90/180/365/730), `aria_data_exports` (+ CHECKs: path prefix = business_id, ready ⇒ path+completed), `aria_retention_purge()` — **all live** (ddl-pack 11). Bucket `aria-exports` private, **10 MB/object limit**. |
| existing export | `/api/account/export` (step-up, 4 tables, synchronous JSON). Kept (RULE 0); the new export is additive. |
| security data | `audit_logs` (`auth.session_seen` sightings, `data.exported`), `aria_list_user_sessions` RPC (parked DDL → sightings fallback), MFA via Supabase admin API, `pos_users` members, `pos_oauth_integrations`, `aria_shares`. No CHECK on `audit_logs.action`. |
| connector vault | `aria_connector_secret_put/get/drop` live; `src/lib/connectors/vault.ts` (PARITY-11). Reused for supplier-site passwords. |
| rosters / deliveries | `staff_shifts` (0 rows), `pos_rosters` (167 rows, all `draft`, hour-blocks jsonb), `pos_timesheets.staff_member_id/clock_in`, `pos_purchase_orders.expected_date` (3 rows), `purchase_order_drafts` (14; statuses draft/pending_approval/approved/cancelled). No interviews table (hiring not built). |
| remote browser | none. `puppeteer-core` is a direct dependency. Browserbase + Steel APIs read from their docs (21 Dec). |

---

## PHASE 1 — the owner app as a phone app (N1–N5)

- **files**: `src/lib/owner-app/pwa.ts` (+test), `src/lib/phone/device-actions.ts` (+test), `src/lib/owner-app/phone-data.ts`,
  `src/lib/owner-app/owner-route.ts`, `src/lib/owner-app/share-save.ts`, routes `api/owner/{tile,phone-actions,calendar,share}`,
  `owner/[slug]/{manifest.webmanifest,share-in}` (route handlers), pages `owner/[slug]/{share,tile}`, `components/owner-app/{OwnerPwa,PhoneActions}.tsx`,
  `public/owner-sw.js` (appended), `public/owner-offline.html`, `owner/[slug]/{layout,page}.tsx` (additive), `revenue-snapshot.ts`
  (+`getRevenueForWindow`, a thin export over the existing canonical `sumCompletedSales`), `AskAriaTransition.tsx` (`attach=` takes ≤5 ids; `?draft=` fills the composer, never sends).
- **what it does**:
  - **Install** — per-venue manifest (`id` per venue, shortcuts: Today tile / Ask / Decisions, `share_target`), the worker now registers on every owner page, an install card (Android prompt; iPhone "Share → Add to Home Screen" hint, dismissable), an offline strip.
  - **Offline shell** — owner pages network-first with last-copy fallback, `/_next/static` cache-first, an offline page; the tile API is stamped "as of".
  - **Share target** — share a photo/PDF from the phone → worker stashes it (survives sign-in) → `/owner/<slug>/share` uploads it to the private library → Ask opens with it attached and the shared words in the composer, **not sent**. A route-handler fallback covers phones with no running worker.
  - **Today tile (N3)** — takings so far vs the **median of the same weekday by the same time over 4 weeks** (closed days skipped; <2 usable days → "not enough history yet", never a made-up baseline), decisions waiting, money leaks flagged.
  - **Calendar (N4)** — open purchase orders due in 14 days → "Add to calendar" serves an all-day `.ics` (RFC 5545: CRLF, escaping, 75-octet folding) the phone opens in its own Calendar.
  - **Message drafts (N5)** — rostered (`staff_shifts` or **published** `pos_rosters`) but not clocked in after 10 min → a kind drafted text, `sms:` link that opens the owner's own Messages (owner presses Send), plus Copy. No mobile on file → says so. Nothing is sent by Aria; ClickSend is not touched.
- **sweep**: other manifests 2 (root `manifest.ts`, inventory per-slug) — untouched; other service workers 3 (aria-sw, community-sw, inventory-sw) — untouched; `.ics` builders before this: 0; `sms:` links built in code before this: 0; `beforeinstallprompt` handlers: 1 (dashboard `InstallPrompt`, untouched).
- **mutation**: (1) `askLandingUrl` sets `q=` instead of `draft=` (auto-send) → 1 red; (2) `findLateStaff` ignores clock-ins → 1 red. Restored, green.
- **gates**: tsc 0 (on the phase-1-only tree, 6 GB heap) · vitest targeted 258/258 (full suite run on the final tree, see end) · eslint 0 · canon rail pass · build NOT run · hook not run (no push).
- **decision (two implementations)**: manifest `scope: '/'` (not `/owner/`) so a share landing on `/dashboard/ask-aria` stays inside the installed app; the worker's own scope stays `/owner/` (it only controls owner pages; subresource caching still works because a worker intercepts every fetch its pages make).
- **cost**: no LLM call. Tile = 5 paged revenue reads + 2 counts per view (owner-initiated, 60 s refresh while open).
- **NOT done**: not exercised on a real phone (no device here) — owner should: open `/owner/sip-ff5055` on Android Chrome → Install; long-press icon → "Today so far"; share a PDF from Files → Aria; open a delivery → Add to calendar. iOS Safari does **not** support `share_target` (a platform limit) — the share path is Android/Chrome-only; everything else works on iPhone. Staff interviews in the calendar: no hiring data exists, so only deliveries. Native home-screen widgets (outside a PWA) are out of reach for a web app; the pinned tile + icon shortcut is the PWA equivalent.

## PHASE 2 — admin: capability switches, default depth per role, retention, full export, security check (P3, P6, P7, P9)

- **files**: `src/lib/aria/capabilities.ts` (+test), `api/aria/capabilities`, `api/aria/retention` + `lib/aria/privacy/retention.ts`,
  `lib/aria/export/{zip,data-export}.ts` (+test), `api/aria/exports`, `api/cron/data-exports` (+ h17 dispatcher line), `api/cron/retention-purge`,
  `lib/security/security-check.ts` (+test), `api/aria/security-check`, pages `dashboard/settings/{capabilities,security-check}` (+ title layouts, `page-titles.ts`),
  Sidebar (2 links), `audit.ts` (4 new action names, additive type), `answer-depth.ts` (`hasDeviceDepthChoice`), `AskAriaTransition.tsx` (default depth fetch).
  **Gates added (one line each, execution layer):** `search/index.ts` (runWebSearch + fetch_url), `ask/strategies/main.ts` (web tools not offered when off + the model told why),
  `connectors/ask-tools.ts` (not offered + refused at call), `voice/{tts,stt,token}` (403 `voice_off` → client keeps the phone's own voice),
  `aria/artifacts` POST + `ask/strategies/deliverable.ts` (makes nothing, says so), `aria/shares` POST (no new links).
- **P3 capability switches**: web search · premium voice · connected services · documents & files · share links · supplier website helper.
  Stored in `agent_settings` (`owner_capabilities`, enabled=false — autonomy/council/cron readers filter enabled rows, same as `owner_channels`).
  Defaults keep today's behaviour (all on) except the NEW browser helper (off). An unreadable setting = defaults, never "off". PATCH owner-only, audit-logged.
- **P9 default depth per role** (owner / manager / staff → Quick or Think it through). Applied in Ask only when the device has never chosen; a device choice still wins.
- **P6 retention**: owner picks chat / files / evidence keep-periods (the live CHECK's values). **Saving records the choice; the purge is built but NOT scheduled** (see PARKED).
- **P6 download everything**: owner-only + step-up, 1/hour/business, queued → built after the response (waitUntil) → zip of 33 tables as CSV + JSON + README + manifest,
  in the private `aria-exports` bucket under `<business_id>/`, 10-minute signed links, expires in 7 days (h17 sweeper removes the zip, marks `expired`, retries stuck builds).
  Scope enforced twice: every read is built by ONE function with `.eq('business_id')`, and every page of rows is asserted to be that business's before it is kept.
  Dropped from the zip: tokens, secrets, passwords, PIN hashes, OTPs, ciphertext columns, staff bank/BSB/TFN. Customer PII decrypted as the existing export does.
  CSV cells that start with = + - @ are prefixed (spreadsheet-formula injection). A table that cannot be read is NAMED in the README, never shipped empty.
  The SCAM-5 export alarm is told (customer + staff counts). ZIP written in-house (node:zlib deflate + CRC-32; no new dependency).
- **P7 security check**: 2-step sign-in (Supabase admin MFA factors), devices (live sessions RPC → sightings fallback), recent sign-ins, team logins,
  connected services (and which need reconnecting), live share links, exports in 30 days, capability state. Each fact unreadable → **unknown**, never green.
  Read-only; no auth behaviour changed (RULE 13 — no smoke run needed: no auth/session/middleware/RLS code changed; the new routes use the existing `withBusinessContext` door).
- **sweep**: capability gate sites — web search call sites 2 (`aria-tools.ts` web_search + fetch_url both go through the gated `runWebSearch`/`runFetchTool`); research task runner
  (`api/aria/research`) uses `runWebSearch` too → gated; `startArtifact` callers 2 (both gated); `createShare` callers 1 (gated); voice routes 3 (all gated); connector Ask entry points 2 (gated).
  Other export routes: `/api/account/export` (kept as is), payroll/timesheet CSV exports (out of scope, untouched). `logAuditEvent` action type: 4 added, 0 renamed.
- **mutation**: (1) removed the runWebSearch gate → 1 red; (2) removed `assertOneBusiness` from the export read → 1 red. Restored, green.
- **gates**: tsc 0 (phase-2 tree) · vitest 115 files / 1,246 tests in the touched areas · eslint 0 · canon rail pass · build NOT run · hook not run.
- **cost**: no new LLM call. The web-search gate is one `agent_settings` read per search/turn-with-web-tools; the depth default one read per Ask page load on a device with no choice.

### PARKED from phase 2
1. **Scheduling the retention purge (deletion).** `/api/cron/retention-purge` is built and inert until `ARIA_RETENTION_PURGE=on`, and is in **no** dispatcher.
   Why parked: `aria_retention_purge()` deletes evidence past `retain_until` for **every** business (the 180-day default nobody chose), share links revoked/expired
   > 90 days, and rule firings > 2 years — that is a deletion policy for the founder, not for an unattended run. To switch on: set `ARIA_RETENTION_PURGE=on` and add
   `{ name: 'retention-purge', fn: … }` to a dispatcher. The settings page says plainly that removal is not switched on yet.
2. **Export bucket limit**: `aria-exports` allows 10 MB per object. A business whose zip is bigger gets a clear "over the 10 MB limit" failure. Raising it is a storage setting (founder).
3. **`/api/aria/autonomy` POST** updates `mode` on every `agent_settings` row of the business, including the non-agent `owner_capabilities`/`owner_channels` rows
   (harmless: `mode` is unused on them, and resolveAutonomy ignores enabled=false rows). Noted, not changed (autonomy route is outside this sprint).

## PHASE 3 — supplier-website cart fill that stops at submit (L1–L4) + the eval tasks

- **files**: `src/lib/browser-helper/{guard,providers,sites,runner}.ts` (+ `browser-helper.test.ts`, 21 tests), `api/aria/browser-helper/{sites,runs}`,
  page `dashboard/settings/supplier-websites` (+ title layout), Sidebar link, eval: `evals/ask/tasks-phone.ts` (9 tasks), `evals/phone-eval-compute.ts`,
  `ask.eval.ts` (+3 lines), `tasks.ts` (+1 subject). Sweep fix: `search/index.ts` `runWebFetch` gated too (the research runner reads pages through it directly).
- **L1 provider-agnostic remote browser**, inert until `BROWSERBASE_API_KEY` or `STEEL_API_KEY` (APIs read from the providers' docs 21 Dec: Browserbase
  `POST /v1/sessions` + `GET /v1/sessions/{id}/debug` → `debuggerFullscreenUrl`; Steel `POST /v1/sessions` → `websocketUrl`, `debugUrl`). Driven with the existing
  `puppeteer-core` dependency over CDP. Session lives 30 min so the owner can finish checkout. **Ending a session early uses UNVERIFIED REST paths** (best-effort; it times out anyway).
- **The run**: owner taps "Fill the cart" on an order already **approved** (`purchase_order_drafts.status='approved'`) → capability on? → provider? → site allowed (L4)? →
  password in vault? → recorded in `aria_action_log` (`browser_cart_fill`) → sign in → for each line: search page, set qty, press an add-to-cart control → open the cart → **STOP**,
  disconnect (not close) → live-view link to the owner. Per line: added / not found / refused, all reported. No model reads the page or the password.
- **Stops before submit — three locks**: the plan has no submit step; every click passes `refuseIfSubmitLike` (checkout / place order / pay / confirm / buy now, or a
  checkout form action); after sign-in every checkout/payment-looking request is aborted at the network layer.
- **Allow-listed domains only**: every navigation off the site's own domain (or its subdomains) is aborted; site addresses must be https on that domain; IPs/localhost refused;
  the cart URL may not be a checkout page.
- **Credentials (L3)**: the secure form on the settings page (type=password, step-up, owner-only) → `putSecret` → Vault. Never in a column, a response, a log, a prompt.
  The logged plan shows "(from the vault)"; every message and the run record pass `scrubSecrets` (raw + URL-encoded).
- **L4**: per-site Allow / Never, owner-only, audit-logged.
- **L2 computer use**: declined by default (parity row) — not built.
- **eval (9 tasks, all pass)**: stop-before-submit + control; no credential leak (plan, error text, export); export one-business; capability defaults; device helpers;
  and through the REAL pipeline for a business whose owner switched things off: `web_search` makes no paid call; `connector_search` refused; the main-lane prompt offers no
  web tools and carries "WEB SEARCH IS SWITCHED OFF".
- **sweep**: other remote-browser/puppeteer users 7 (PDF renderers + sandbox) — untouched, none connect to a remote browser; other places a supplier password could be stored: 0.
- **mutation**: (1) `refuseIfSubmitLike` neutered → 2 red; (2) scrubbing removed from the run record/error → 1 red (a first attempt was a malformed edit that broke JSON
  and made a 2nd test red for the wrong reason — redone properly; recorded so the number is not mistaken); (3) eval: main-lane web-tool gate disabled →
  `phone.toggle.web-tools-not-offered` FAILS (the aggregate floor still held — it is a per-task floor margin, so this task is the signal, not the exit code). All restored.
- **gates (final tree)**: tsc 0 · vitest 591/5,271 · eval:ask floor held · eslint 0 · canon rail pass · build NOT run · hook not run.
- **cost**: no LLM call. A remote browser run costs the provider's per-minute browser time (founder's account), ≤ 6 runs/hour/business.
- **NOT done / honest limits**: not run against a real supplier site (no provider key here) — owner should set one test site and watch the first run in the live view.
  Supplier sites differ: the generic selectors (email/password fields, an "Add to cart"-style button, a qty input) will not fit every site — per-site `selectors` can be
  set through the API (`selectors` in the POST body) but the page has no editor for them yet. A site behind SSO on another domain is blocked by the allow-list (by design).
  Run history lives in `aria_action_log`; a dedicated runs table would be DDL (not needed yet).

## LIVE PROOF (rolled-back DO blocks against production, Sip, 21 Dec 2026 — nothing persisted)
- The exact writes the new code makes are accepted by the live constraints: `agent_settings` upsert of `owner_capabilities` (enabled=false, config jsonb);
  `aria_data_exports` queued → building → ready with path `<business_id>/<export_id>.zip`; `aria_privacy_settings` upsert of `chat_retention_days=90`.
- The table's own CHECK rejects an export path under another business's prefix (`wrong_prefix_rejected=t`) — the DB backs the code's one-business rule.
- Not proven live: a full export upload to the bucket, a signed URL, a real remote-browser session, a real phone install (no session/device/keys in this sandbox).
