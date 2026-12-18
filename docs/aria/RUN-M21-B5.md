# RUN-M21-B5 — ZOD-BOUNDARY batch 5: the till (`api/pos`) (18 Dec 2026)

Founder: "Fix everything". Five parallel workers, extra POS rules (sale path never slower; every
body the till sends today still accepted; cash, card, refunds, voids, gift cards, loyalty, Stripe,
PINs/authorisation and installed-app callers SKIPPED).

- **134 of 206 POS routes moved.** 72 skipped and left on the list (money/loyalty/auth/void paths,
  whole-body writers, helpers that take the body whole). **257 of 698 routes remain overall.**
- Live check: `pos_modifiers` EXISTS (RULE 6's note that it does not is out of date).
- mutation: raw read added to a migrated route → wall red; restored → green.
- gates: tsc 0 · vitest 2329/2329 · eslint 0 · canon rail pass · build: Vercel after push.
- NOT verified in a browser or over HTTP; the till was not run.
- Defects found are fixed or parked in LIVE-REPAIR-5.
