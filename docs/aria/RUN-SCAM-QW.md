# RUN-SCAM-QW — scam-protection quick wins (watch-and-warn only)

Source plan: research report "Scam protection for Aria owners" (19 Dec 2026), "biggest gains for
least effort" — items 9, 7, 17, 20 and the extra signals on 1. Committed locally on `main`, NOT
pushed (coordinator instruction). Gates per item: scoped `tsc` (memory-tight box — full
`npm run build` not run, see each item), `vitest` on the item's tests, eslint, canon-rail-guard
`--working-tree` (new files `git add -N`'d). No DDL written or applied. Nothing holds money, blocks
anyone, or messages anyone but the owner.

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
