# RUN-M21-B3 — ZOD-BOUNDARY batch 3 (18 Dec 2026)

- **133 routes moved** across agents, admin, seo, social, reels, recipes, customers, invoices,
  training, tickets, settings, reports, onboarding and smaller directories. **458 of 698 remain.**
- Four parallel workers on separate lists (two were stopped by the usage limit and resumed);
  reviewed and gated in one place. Every schema was run by its worker against the bodies the
  in-repo callers send (≈180 bodies): all accepted, values unchanged; bad bodies refused.
- Skipped and left on the list (10): routes that write the whole body into the database
  (announcements, widget-config, feature-flags, reviews PATCH, tickets/templates/[id],
  marketing/templates, admin/support POST), a webhook (reels/fal-webhook), and two that send to
  customers or Google with no in-repo caller (agents/reputation/request, social/google/post).
- mutation: raw read added to a migrated route → wall red; restored → green.
- gates: tsc 0 · vitest 2029/2029 · eslint 0 on changed files · build: Vercel after push.
- No LLM call added or changed.
- NOT verified: no route exercised over HTTP; not clicked through in the app.
- Defects the workers found are fixed or parked in LIVE-REPAIR-3 (founder: "Fix all of that").
