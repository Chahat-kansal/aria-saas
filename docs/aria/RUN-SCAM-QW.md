# RUN-SCAM-QW — scam-protection quick wins (watch-and-warn only)

Source plan: research report "Scam protection for Aria owners" (19 Dec 2026), "biggest gains for
least effort" — items 9, 7, 17, 20 and the extra signals on 1. Committed locally on `main`, NOT
pushed (coordinator instruction). Gates per item: scoped `tsc` (memory-tight box — full
`npm run build` not run, see each item), `vitest` on the item's tests, eslint, canon-rail-guard
`--working-tree` (new files `git add -N`'d). No DDL written or applied. Nothing holds money, blocks
anyone, or messages anyone but the owner.

## SUMMARY (for someone away all day)

5 items done, 0 halted, 1 DDL parked. Commits (local, not pushed): eb64975 QW2 · 2b824ce QW1 ·
40c9d07 QW3 · f33897c QW4 · af8aecc QW5.

1. **Add `GOOGLE_WEB_RISK_API_KEY`** (Vercel, Production + Preview). Until then every link says
   "Link check not connected" — never "safe".
2. **New page `/dashboard/scam-check`** (owner-only): "Pause before you pay" + "I've been scammed".
   It is not in the sidebar yet (shared nav file left alone) — reachable by URL only.
3. **Parked DDL:** a proper append-only `scam_incidents` table (SQL below, QW3). Today the incident
   record lives in `audit_logs`, which the owner's RLS lets them edit.
   Also: the privacy policy should disclose AI scoring of pasted content (OAIC rule from 10 Dec 2026).

Full `npm run build` was NOT run (memory-tight box, per coordinator); gates were scoped tsc +
vitest + eslint + canon rail per item.

## Founder must add (env)

- `GOOGLE_WEB_RISK_API_KEY` — Google Cloud API key with the Web Risk API enabled. Without it every
  link check reports "Link check not connected" (never "safe").

---

## QW2 — link check (Google Web Risk Lookup)

- `src/lib/security/link-check.ts` (new), `src/lib/security/link-check.test.ts` (new, 6 tests).
- API read live 19 Dec 2026 (docs.cloud.google.com/web-risk/docs/lookup-api): GET
  `v1/uris:search`, one URL per call, `{threat:{threatTypes}}` on match, `{}` on none. Only
  MALWARE + SOCIAL_ENGINEERING requested (the two values confirmed on that page).
- States: `listed_threat` · `not_listed` ("not on Google's list — NOT a safety check") ·
  `not_connected` (no key) · `error` (could not check) · `invalid`. No state says "safe".
- Sibling sweep: `webrisk|safe browsing|scamwatch|idcare|lookalike` in src → 0 prior helpers.
- Mutation: removed the no-key guard + ignored `threat` → 2 tests red; restored → 6/6 green.
- Gates: scoped tsc 0 · vitest 6/6 · eslint 0 · canon rail pass · hook not run (no push).

## QW1 — "Pause before you pay" checker

- New: `src/lib/security/lookalike-domain.ts` (shared with QW5), `src/lib/security/pause-check.ts`,
  `src/lib/security/pause-check.test.ts` (13 tests), `src/app/api/security/pause-check/route.ts`,
  `src/app/dashboard/scam-check/page.tsx` (`/dashboard/scam-check`).
- Edited (additive): `src/lib/aria/types.ts` (+`scam_check` agent key), `src/lib/audit.ts`
  (+`security.scam_check`, `security.scam_incident_step`), `src/lib/security/activity-feed.ts`
  (readable line for a check), `scripts/ai-cost-model.json` (+1 estimated component).
- Order: rules (13 text rules, look-alike hosts incl. the business's OWN supplier email domains,
  IP/short/cheap-TLD links, overseas/190 numbers) → Web Risk (QW2) → ONE Haiku pass via
  `callModel` (agent_key `scam_check`, role `classify`) only if the rules have not already said
  likely_scam. The model can raise "nothing found" to "suspicious", never higher and never lower.
  Content fenced as untrusted data. Best verdict is "No common scam signs found — does NOT mean safe".
- Steps always include "call back on a number you already have"; bank scam line, IDCARE
  (1800 595 160 individuals / 1800 595 170 small business — read live from idcare.org/contact
  19 Dec 2026), Scamwatch + ReportCyber URLs (read live via vic.gov.au 19 Dec 2026).
- Privacy: content lives only for the request; activity log gets metadata only (test asserts no
  content/link/number in it); aria_ai_calls request_summary is a fixed string. Owner-only
  (withBusinessContext); rate limit 30/hour/user.
- RULE 11: +$0.0013/business/day mid (AI as-is $1.0426 → $1.0439), high $0.13.
- Sibling sweep: existing scam/lookalike/edit-distance helpers → 0; rate limiter reused; gateway reused.
- Mutation: removed rules-first short-circuit → 1 red; dropped "strong ⇒ likely_scam" → 4 red. Restored → 13/13.
- Rendered check: real `runPauseCheck` on an ATO/myGov lure → likely_scam, 6 reasons,
  link_check `not_connected`, model skipped. NOT verified through a browser/dev server (memory-tight box).
- Gates: scoped tsc 0 (sanity-checked: an injected type error is caught) · vitest security/ 114/114 ·
  eslint 0 · canon rail: my files clean (1 violation reported in another worker's
  `src/lib/pos/refund-limits.ts:114`, not touched).
- NOT done: no nav entry (shared nav file, other workers active) — page is reachable by URL only;
  linking it from the sidebar/Account security is a follow-up. No image upload (text only).
  Privacy-policy disclosure of AI scoring (OAIC, from 10 Dec 2026) is a founder/legal item.

## QW3 — "I've been scammed" guide + timestamped record

- New: `src/lib/security/scam-incident.ts`, `scam-incident.test.ts` (7 tests),
  `src/app/api/security/scam-incident/route.ts` (GET/POST, owner-only). The guide is a section on
  `/dashboard/scam-check` ("Get help now"). Feed label added in `activity-feed.ts`.
- Order: bank scam line FIRST for every scam type, then the type's own steps (lock accounts,
  evidence, ReportCyber, Scamwatch, IDCARE 1800 595 170 business / 1800 595 160 individuals,
  credit ban, telco "SOS only", warn suppliers/staff/family), then the rest.
- Store decision (live schema, 19 Dec 2026): no incident/scam table exists; `audit_logs` fits a
  timestamped owner record (owner-only RLS, no action CHECK). One row per ticked step,
  `action='security.scam_incident_step'`, `resource_id`=incident uuid, metadata = fixed step id,
  fixed scam-type id, optional reference (`[A-Za-z0-9 #/-]{1,40}` — no free text, so no card
  numbers or notes can land there).
- Credit-ban duration/bureau details from the report were NOT re-verified (idcare.org fact-sheet
  fetch failed), so the copy names no durations or bureaus.
- Mutation: bank moved after type steps + reference regex loosened → 2 red; restored → 7/7.
- Gates: scoped tsc 0 · vitest 7/7 · eslint 0 · canon rail (below, with QW3 files).

### ⚠ PARKED (DDL — founder applies via MCP) — a proper incident record

Why: audit_logs' only policy is `FOR ALL` (owner can edit/delete their own rows), and it has no
place for amount lost / payment method / date of payment, which a bank dispute needs.

```sql
create table public.scam_incidents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null,
  scam_type text not null check (scam_type in ('invoice_bank_change','account_takeover','investment_crypto','phishing_login','remote_access','identity_documents','other')),
  amount_lost numeric(12,2) check (amount_lost is null or amount_lost >= 0),
  payment_method text check (payment_method is null or payment_method in ('bank_transfer','card','crypto','gift_card','cash','other')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.scam_incident_steps (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.scam_incidents(id) on delete cascade,
  step_id text not null,
  reference text check (reference is null or reference ~ '^[A-Za-z0-9 #/-]{1,40}$'),
  done_at timestamptz not null default now()
);
alter table public.scam_incidents enable row level security;
alter table public.scam_incident_steps enable row level security;
create policy scam_incidents_owner_select on public.scam_incidents for select
  using (business_id in (select id from public.businesses where user_id = auth.uid()));
create policy scam_incident_steps_owner_select on public.scam_incident_steps for select
  using (incident_id in (select i.id from public.scam_incidents i join public.businesses b on b.id = i.business_id where b.user_id = auth.uid()));
-- No insert/update/delete policies: writes go through the owner-only route with the service role,
-- which makes the record append-only from the owner's session.
create index scam_incidents_business_idx on public.scam_incidents (business_id, created_at desc);
create index scam_incident_steps_incident_idx on public.scam_incident_steps (incident_id, done_at);
```

## QW4 — export alarm ⨝ recent new-device sign-in

- Edited (additive): `src/lib/security/export-watch.ts` (SCAM-5), `export-watch.test.ts` (+3 tests),
  `activity-feed.ts` (one suffix on the export line).
- `recordDataExport` now also reads this account's SCAM-3 sightings (`audit_logs` action
  `auth.session_seen`, same user_id, last `NEW_DEVICE_JOIN_HOURS`=24h) and, if one has a `new_*`
  verdict, adds flag `after_new_device_sign_in`. Severity (payload + audit metadata): `high` for
  one reason; `critical` when the export is also large or outside hours → title starts
  "Possible account takeover:" and the reason names the device/region. Priority stays `urgent`
  (already the CHECK's top value — nothing lowered). A failed sightings read → join unknown,
  not claimed; the other two flags still run. Still watch-only, still nothing blocked.
- Behaviour change (upgrade): a SMALL in-hours export now alerts if it follows a new-device
  sign-in within 24h — before, it was silent.
- Limit: SCAM-3 records only the OWNER's sign-ins (session-seen is owner-only), so the join only
  fires for exports by the owner's account; a manager's export cannot be joined yet.
- Mutation: removed the flag push → 2 red; severity always `high` → 1 red. Restored → 15/15.
- Gates: scoped tsc 0 · vitest security/ 124/124 · eslint 0 · canon rail pass.
- NOT verified against the live DB through a real export (no dev server); proven at the pure layer.

## QW5 — extra signals on the supplier bank-change card (MB2 P4)

- Edited (additive): `src/lib/inventory/supplier-payment-details.ts` (+`assessBankChangeContext`,
  optional 3rd arg to `buildPaymentChangeCard`), `invoice-dock-review.ts` (optional `context` arg
  on `reviewSupplierPaymentDetails` + `loadBankChangeSignals`), test file (+6 tests).
- Signals, each `flag | clear | unknown`: look-alike sender (shared `lookalike-domain.ts`, vs the
  supplier's pos_suppliers email/order_email; free-mail known address → unknown), reply-to domain
  mismatch, off-pattern amount (first bill ≥ $2,000, or ≥ 3× median prior bill from
  supplier_invoices by supplier_name — that table has no supplier_id), risky timing (Friday ≥ 12:00,
  weekend, public holiday or the day before, in the business timezone; holidays from
  `award-rates.ts` PUBLIC_HOLIDAYS which ENDS 2026-12-26 → later dates report holiday check unknown).
- Without `context` the card is byte-identical to before (test asserts). Flagged signals append to
  `aria_reason`; all four go into `payload.rows` (⚠ flag / ? unknown) and `payload.extra_signals`.
- Data reality: `reviewSupplierPaymentDetails` still has NO caller (supplier_invoices empty; waits on
  V6 inbox/OCR), and no table stores a bill's sender/reply-to/received time — the caller must pass
  them. Proven at the pure layer only.
- Discovered: PUBLIC_HOLIDAYS stops at 2026-12-26 — payroll/roster pricing that uses it will also
  miss 2027 holidays (`src/lib/staff/award-rates.ts`, outside this domain; not touched).
- Mutation: look-alike branch disabled + unknown guard removed → 3 red; holiday-unknown forced
  known → 1 red. Restored → 16/16.
- Gates: scoped tsc 0 · vitest inventory+security 377/377 · eslint 0 · canon rail: my files clean
  (2 violations reported in another worker's `src/app/login/mfa/page.tsx`, not touched).
