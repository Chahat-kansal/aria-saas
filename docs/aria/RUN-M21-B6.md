# RUN-M21-B6 — ZOD-BOUNDARY batch 6 (finish) — run of 21 Dec 2026

## Summary — for someone who has been away

- **Phases done: 8. Parked: 0.** Branch `m21-b6`, 8 commits + this log, **not pushed** (the coordinator
  merges and pushes; RULE 21's one push happens there).
- **Request bodies:** 70 more routes moved (community 27, inventory staff app 15, public/bookings/owner
  app/staff portal/misc 18, integrations 10). **248 → 178 listed — and every one of the 178 is a skip
  by rule** (POS money/void/refund/gift-card/loyalty/PIN, loyalty, auth, third-party tokens, webhooks and
  other outside callers, whole-body writes, parked warehouse). Nothing is left for lack of time.
- **Query strings — new wall (11b):** a route that reads `searchParams` without `validateQuery()` now
  fails the unit suite. 437 routes were listed on the day; **237 moved, 200 left** (106 skips by the same
  rules, 94 inline reads for a hand batch).
- **Form data — new wall (11c):** 29 routes listed (not 25); **24 moved, 5 left** (the Ask turn route and
  four webhooks).

The three things to know:

1. **The installed apps keep working.** Customer app, inventory staff app (including payloads its
   offline queue replays after a deploy) and owner phone app routes got permissive schemas: every field
   optional, wide types, unknown fields kept. Every body the in-repo callers send was run through the
   schemas as written in the files — 105 bodies accepted unchanged, 72 wrong-typed bodies refused.
2. **The query-string schemas refuse nothing yet, on purpose.** They name each route's keys as optional
   strings and hand back the same `searchParams`, so behaviour is identical and the security wall that
   looks for `searchParams.get('business_id') ?? getBid(` still sees it. The value is the wall; tightening
   a key (uuid, enum, number) is per-route work for a later batch that reads each route's callers.
3. **Whole-repo `tsc` could not be run to completion in this sandbox** (killed by the kernel / out of
   heap — 8 GB shared with other agents' tsc runs). Every phase passed a subset tsc covering every
   changed file and everything it imports; see the gates note below and the end of this log.

### Discovered (not touched)

- `community/live/viewers` POST has no auth: anyone can set `viewer_count` / `peak_viewers` on any
  active stream by id. Authorisation → repair sprint.
- The index said 25 form-data routes; there are 29.

## Method (unchanged from B1–B5)

- Each route's schema is written from the handler's own reads and from every in-repo caller's body.
  `z.object({...}).passthrough()`, every field `.nullish()`, wide primitives (`zId`, `zNumeric`, `zFlag`),
  line lists only checked to be lists. The handler keeps its existing type annotation (`bodyParse.data as T`)
  and every one of its own 400 messages — only the boundary is new.
- Optional bodies (`.json().catch(() => ({}))` and `try { body = await req.json() } catch {}`) go through
  `validateOptionalBody` so an empty POST still means `{}`. A route that answered its own message for a
  non-JSON body keeps that message (`parseBody`).
- Installed-app callers (customer app = community + `/[slug]` CX pages, inventory staff app with its
  offline replay queue, owner phone app): permissive only. A stale bundle's body is accepted if any
  previous version of the in-repo caller could have sent it.
- Proof per phase: an ad-hoc script evaluates each schema **exactly as written in the route file** and
  parses the bodies the in-repo callers send (must pass, values unchanged, key order ignored) and a
  wrong-typed body (must fail). Not committed — it is a check, not a test.

## Gates note (honest)

The whole-repo `tsc --noEmit` was killed by the kernel twice (exit 137) and ran out of heap once at 5 GB
(exit 134): the sandbox has 8 GB shared with other agents' tsc/vitest runs. Each phase was type-checked
with a **subset tsc** — a temporary tsconfig extending the real one, `files` = every changed route,
which type-checks those files and everything they import. Whole-repo tsc is re-attempted at the end
(see the summary for the result).

## PHASE 1 — community (27 routes)

- routes: block, chats, dm, engagement, follows (POST+PATCH), live, live/[id]/chat, live/viewers,
  owner/{ai-draft, b2b-follows, block, chats, cross-post, highlights, listings (POST+PATCH),
  marketer/drafts, marketer/post-all, marketer/rules, posts (POST+PATCH), profile},
  posts, posts/[id]/aria-reply, push/subscribe, push/unsubscribe, report, session (POST+PATCH), story-view.
- consumer test (RULE 20): most are called by the installed customer app (`/community`), some by the
  owner dashboard. Schemas are permissive (every field nullish, ids string-or-number, flags any form,
  free text string-or-number where the handler does `String(x)` / `.toString()`); unknown keys kept.
  Status changes only for bodies no caller sends (not JSON on a required-body route → 400 instead of 500;
  a wrong-typed field → 400).
- proof: 27 schemas, 44 caller bodies accepted unchanged, 29 wrong-typed bodies refused, 0 failures.
- sweep: 27 community routes were on the list; 27 moved, 0 left.
- mutation: a raw `req.json()` added back to `community/block` → wall red (1 test); restored → 7 green.
- gates: subset tsc 0 · vitest 5344/5344 (599 files, other phases stashed) · eslint 0 · canon rail pass.
- list: 248 → 221.
- discovered: `community/live/viewers` POST has no auth — anyone can set `viewer_count`/`peak_viewers`
  on any active stream by id. Not touched (authorisation = PARK); for a repair sprint.
- no LLM call added or changed: $0.00/business/day.
- commit: `2e99aee`.

## PHASE 2 — inventory (15 routes)

- routes: inventory/app/[slug]/{adjust, buying, count, expiring, fresh, loss, receive, review, scan,
  stocktake, tasks, ticket-batch, transfer, waste}, inventory/reports.
- skipped: `inventory/app/[slug]/login` — a staff PIN sign-in (PIN/auth paths stay on the list, as B5).
- consumer test (RULE 20): the staff app is an installed PWA and its offline queue (`enqueueSafe`)
  replays queued payloads after a deploy. Every field nullish and wide (ids string-or-number, numbers
  number-or-string, flags any form), line lists (`lines`, `items`, `recipients`) only checked to be
  lists, unknown keys kept — any payload a past or present build of the staff app could have queued
  still passes. Stock still moves only through the same rails; nothing about what is written changed.
- proof: 15 schemas, 23 caller bodies (including the queued count/waste/adjust/receive/loss/temp
  payloads with their nulls) accepted unchanged, 15 wrong-typed bodies refused, 0 failures.
- sweep: 16 inventory routes were on the list; 15 moved, 1 left (login).
- mutation: a raw `req.json()` handler added to `inventory/app/[slug]/tasks` → wall red (1 test);
  restored → 7 green.
- gates: subset tsc 0 · vitest 5344/5344 (P3 stashed; one earlier run showed 1 failure under load that
  did not reproduce on two re-runs — not in a file this phase touches) · eslint 0 · canon rail pass.
- list: 221 → 206.
- commit: `b92ac73`.

## PHASE 3 — public, bookings, owner app, staff portal, misc (18 routes)

- routes: bookings/public (POST+PATCH), bookings/availability-settings, public/cx/[slug]/{favourites,
  notifications, me (PATCH)}, public/instore/{chat, help, recipe}, public/scan-and-go/cart,
  owner/{ask, jobs, jobs/[id], push (POST+DELETE)}, staff-portal/leave, staff/portal/messages
  (POST+PATCH), execute, execute-autofix, features/query.
- `public/cx/*` and `owner/*` are installed-app routes (customer app, owner phone app): permissive as P1.
  `public/cx/[slug]/me` PATCH keeps its own "Bad request" answer for a non-JSON body (`parseBody`);
  favourites/notifications keep "a missing body is {}". Dead params (`customer_id`, `phone`) are still
  accepted so an old cached app keeps working.
- bookings/public: Turnstile and the rate limit are untouched and still run in the same order; the
  schema lists every field the booking page, manage page and cancel page send.
- features/query: the table and column allow-lists in the handler are unchanged; the boundary only
  adds "query is an object with string table/type".
- proof: 18 schemas, 27 caller bodies accepted unchanged, 18 wrong-typed bodies refused, 0 failures.
- mutation: a raw `req.json()` put back into `owner/jobs` → wall red (1 test); restored → 7 green.
- gates: subset tsc 0 · vitest 5344/5344 · eslint 0 · canon rail pass.
- list: 206 → 188.

### Left on the list in these directories, and why (same skip rules as B5)

| route | why |
|---|---|
| bookings (POST/PATCH), bookings/services | PATCH spreads the whole body into the row (`...rest` / `...updates`) — a mass-assignment repair, not a schema; POST carries `deposit_amount` (money) |
| bookings/remind | sends an SMS to a customer; no in-repo caller, so the body cannot be proven |
| public/place-order/[business_id] | places a paid order (money) |
| public/scan-and-go/finish | checkout + loyalty phone |
| public/kiosk/loyalty-scan, public/loyalty/[business_id]/enrol, public/instore/loyalty | loyalty |
| public/cx/[slug]/checkin | visit check-in (loyalty earn path) |
| public/cx/[slug]/linked-cards | unlinks a loyalty card (deletion + loyalty identity) |
| public/widget/chat, widget/chat | called by `public/widget.js` embedded on other people's websites — an outside consumer (RULE 20) |
| public/bookings/[business_id] | whole-body `Record` with no live caller (the sibling of bookings/public, see BOOKINGS-PUBLIC-PROTECT-1) |
| staff-portal/auth, staff-portal/verify | sign-in / OTP (auth) |
| owner/access, owner/decisions, owner/decisions/stepup | who may do what, and approving decisions with a step-up token (authorisation) |
| staff, staff/[id] | body goes through the `pickStaffFields` allow-list whole (B4 decision kept) |
- commit: `1b23b4d`.

## PHASE 4 — integrations (10 routes)

- routes: basiq/{disconnect, sync-transactions}, csv (the JSON branch; the multipart branch is the
  form-data wall's business), slack/{channel, disconnect, send, status}, square/{disconnect,
  import-products}, xero/auto-sync. All owner-dashboard callers, all in this repo.
- skipped (left on the list): lightspeed/import-products, shopify/import-products, shopfront/import
  (each takes a third-party access token in the body — secrets, not a sweep); square/sync (a `_cron`
  flag in the body chooses between CRON_SECRET auth and user auth — auth path); xero/approve-sync,
  xero/skip-sync (approving what is posted to the owner's accounting ledger — money/authorisation).
- proof: 10 schemas, 11 caller bodies accepted unchanged, 10 wrong-typed bodies refused, 0 failures.
- mutation: a raw-read handler added to `slack/send` → wall red (1 test); restored → 7 green.
- gates: subset tsc 0 · vitest 5344/5344 · eslint 0 · canon rail pass.
- list: 188 → 178.
- commit: `372edca`.

### Body wall after P1–P4: 178 left, all on purpose

pos 63 (B5's money/void/refund/gift-card/loyalty/PIN skips) · warehouse 34 (parked) · loyalty 23 ·
aria 15 (B2's list) · integrations 6 · public 10 · owner 3 · bookings 3 · billing 3 · gift-cards 3 ·
stripe 3 · staff-portal 2 · staff 2 · auth 2 · inventory 1 (login) · agents/reputation/request,
cx/[slug]/auth, reels/fal-webhook, social/google/post, webhooks/clicksend-inbound, widget/chat (1 each).
Every one of them is a skip by rule (money, loyalty, auth/PIN, tokens, outside consumers, whole-body
writes, parked warehouse, SMS with no caller). None is left for lack of time.

## PHASE 5 — WALL 11b (query strings) + `validateQuery` + the `api/aria` query batch (45 routes)

- the wall: `readsRawQuery()` in `src/lib/api/route-input-rule.ts` recognises the four raw forms the
  tree uses (inline `new URL(req.url).searchParams`, destructured `{ searchParams } = new URL(req.url)`,
  `req.nextUrl.searchParams`, and a local bound to `new URL(req.url)` whose `.searchParams` is read —
  writes to an outbound URL are not reads). `src/lib/api/route-query-rule.test.ts` (new) sweeps every
  route on every push; `route-query-grandfather.json` (new) lists the **437** routes that read a raw query
  string on the day the wall went up; the list can only shrink (same three checks as WALL 11).
  Sanity check of the predicate: every route containing `searchParams.get/getAll/has/entries/forEach/keys`
  is on the list (0 missed).
- the helper: `validateQuery(req, schema)` + `queryObject()` in `validate.ts` (additive). It validates the
  first value of each key (exactly what `searchParams.get` returns) and hands back the SAME
  `URLSearchParams`, so a migrated route keeps every `searchParams.get('k')` line unchanged. That matters
  twice: behaviour is identical by construction, and WALL `authz-shape-rule` (which looks for
  `searchParams.get('business_id') ?? getBid(` shapes) still sees exactly what it saw before.
- the batch: 45 `api/aria` routes. Mechanical, checked: the destructure/local line is replaced by
  `validateQuery` + `const searchParams = qp.params`; the schema names every key the file reads as an
  optional string, unknown keys kept. 14 `api/aria` routes use inline forms and stay listed.
- honest limit: these schemas declare the keys and enforce "string" — which a query value always is. They
  refuse nothing today. What the batch buys is the wall (a new raw read fails the suite) and one named
  place per route where a key can be tightened (an enum, a uuid, a number) by a later batch that has read
  that route's callers.
- tests: `validate.test.ts` +4 (first value like get(); same params so getAll/has unchanged; empty is {};
  a refused value is a 400). Predicate tests: 7 raw forms caught, 4 non-reads ignored.
- mutation: (a) the raw destructure put back into `aria/actions` → WALL 11b red (1 test); (b)
  `queryObject` changed to keep the LAST value → "takes each key's first value" red (1 test); both
  restored → green.
- gates: subset tsc 0 · vitest 5354/5354 · eslint 0 · canon rail pass.
- query list: 437 → 392.
- commit: `82f01ea`.

## PHASE 6 — query strings: `api/pos` (69 routes)

- moved: the till's read routes — catalogue (products, variants, modifiers, categories, price lists),
  KDS (kds, stations, active tickets, all-day), reports (sales, cashier, commission, inventory, [type]),
  stock (inventory, transfers, outlet-transfers, batches, expiry, waste, dead-stock), staff (staff,
  shifts, timesheets, leave), customers, outlets, suppliers, purchase orders, menu config and the rest.
  `pos/customers` had a second, renamed destructure (`{ searchParams: sp }`) in the same handler — now
  `const sp = searchParams` from the one validated read, keys added to its schema.
- skipped, left listed (B5's rules, applied to query strings too): sale/sales/payments/refund/void/cash/
  manager-override/users/split/store-credit/layby/returns/tabs/tips/terminal/canopy-pin/loyalty/
  gift-cards (21), plus `sessions` (till sessions with the cash float), `park` (held carts),
  `mobile-session` and `permissions/*` (auth) by choice. 12 use inline forms and stay listed.
- sale path: `products/scan` (barcode lookup at the till) now does one synchronous parse of a handful of
  string keys before the same query — no network call, no await added.
- mutation: an inline raw read added to the migrated `pos/waste` → WALL 11b red (1 test); restored → green.
- gates: subset tsc 0 · vitest 5354/5354 · eslint 0 · canon rail pass.
- query list: 392 → 323.
- commit: `97f9d4e`.

## PHASE 7 — query strings: every other directory (123 routes)

- moved: community 21, agents 13, staff 9, social 7, owner 5, public 5, training 5, bookings 4, seo 4,
  integrations 3, visa 3, and 1–2 each in ~35 more directories. `reports/weekly-records` had a second
  renamed destructure in the same handler — folded into the one validated read, `id` added to its schema.
- installed-app and outside callers (community, public/cx, owner, widget): safe by construction — the
  schemas are optional strings with unknown keys kept, so no query any client sends is refused; status
  codes and responses are unchanged.
- skipped, left listed (81): admin (9), loyalty (21), gift-cards, stripe, warehouse (25, parked), webhooks
  (4), every OAuth connect/callback route (24 — the `state`/`code` handshake is auth), owner/access,
  owner/decisions. 68 more use inline forms (`new URL(req.url).searchParams.get(…)` inside an expression,
  `req.nextUrl`) that the mechanical pass does not rewrite; they stay listed for a hand batch.
- mutation: the raw destructure put back into `weather` → WALL 11b red (1 test); restored → green.
- gates: subset tsc 0 · vitest 5354/5354 · eslint 0 · canon rail pass.
- query list: 323 → 200.
- commit: `05ca186`.

## PHASE 8 — WALL 11c (form data) + `validateForm` / `parseForm` + 24 routes

- the wall: `readsRawForm()` (`req.formData()` / `request.formData()`) and
  `src/lib/api/route-form-rule.test.ts` (new), same three checks. **29** routes read a raw multipart
  body on the day (the index said 25); 24 moved in this phase, so the list starts at **5**.
- the helpers (`validate.ts`, additive): `validateForm` (an unreadable body is a 400 'Invalid form body' —
  for the routes that used to throw on one) and `parseForm` (an unreadable body gives `form: null` so the
  route answers with ITS OWN message, exactly as its `.catch(() => null)` / try-catch did). Both return
  the SAME `FormData`, so every `form.get / getAll` line is unchanged. `zFormText` (a text field),
  `zFormFile` (a file — or a string, because every handler already answers "not a file" itself).
- moved (24): aria/ask/photo-proposal, aria/ask/upload, aria/receipt-scan, aria/studio/upload,
  audit-checks/photo, community/members/avatar, community/owner/media, community/upload-media,
  compliance/upload, delivery/import-csv, integrations/csv (multipart branch), owner/share (the PWA
  share target; `getAll('files')` unchanged), pos/media, pos/menu-extract, pos/migrate,
  pos/products/import, pos/products/upload-image, pos/recipes/import, reels/upload, social/media,
  social/upload-image, upload, visa/upload, voice/stt.
- what is now refused: a FILE sent where a route reads a TEXT field (e.g. `kind`, `business_id`). Every
  in-repo `FormData.append` of a text field was checked (26 call sites): all append strings.
- left listed (5): aria/ask (the turn route — one exit, WALL 9; its attachments path is its own batch) and
  four webhooks (clicksend-inbound, email-unsubscribe, nps-response, owner-whatsapp — outside senders).
- mutation: (a) the raw `formData()` put back into `upload` → WALL 11c red (1 test); (b) `formObject`
  made to keep the LAST value → "returns the data and the SAME form" red (1 test); restored → green.
- gates: subset tsc 0 · vitest 5364/5364 · eslint 0 · canon rail pass.
- commit: `f2555e7`.

## End of run

- whole-repo `tsc --noEmit`: attempted four times (exit 137 ×3 — killed by the kernel while other
  agents' tsc/vitest runs held the shared 8 GB; exit 134 once — heap at 5 GB). **Not obtained.** Every
  phase passed the subset tsc (all changed route files + `validate.ts` + `route-input-rule.ts` + the new
  tests, and everything they import). Nothing in the repo imports a route module except tests, which
  vitest ran; `validate.ts` and `route-input-rule.ts` changed only by addition. The pre-push hook's tsc
  and the Vercel build on the merge are the whole-repo check — **run `npx tsc --noEmit` on the merged tree.**
- `npm run build`: not run (sandbox, per the common brief) — the Vercel deploy is the build check.
- `npm run check:live`: not run (no keys here). No route was exercised over HTTP and nothing was clicked
  through in a browser; the proof is the schema script against the real caller bodies, the unit suite
  and the walls.
- not pushed. No DDL. No LLM call added or changed ($0.00/business/day).
