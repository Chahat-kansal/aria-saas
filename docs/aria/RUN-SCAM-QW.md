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
