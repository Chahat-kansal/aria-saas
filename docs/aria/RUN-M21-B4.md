# RUN-M21-B4 — ZOD-BOUNDARY batch 4 (18 Dec 2026)

- **58 routes moved** (staff management, setup, documents, chat/builder/plugins, misc singles).
  **393 of 698 remain.** Held back: pos, inventory, community, loyalty, public, staff-portal,
  bookings, stripe, billing, auth, cx, webhooks (founder present), plus warehouse (parked),
  owner (installed phone app), gift-cards (money), integrations (tokens), execute*.
- `src/app/staff/portal` has no manifest or service worker — treated as normal pages.
- Skipped (7): staff/leave POST+PATCH and staff/leave/[id] (whole-body writes → repair sprint),
  staff/route + staff/[id] (body goes through the pickStaffFields allow-list), widget/chat
  (public/widget.js), features/query, staff/portal/messages (left by a cautious worker).
- mutation: raw read added to a migrated route → wall red; restored → green.
- gates: tsc 0 · vitest 2205/2205 · eslint 0 · canon rail pass · build: Vercel after push.
- NOT verified over HTTP or in the app. No LLM call added or changed.
- Plan addition in the same push: C-I (Aria runs several tasks at once) + rows M11P1–P4.
