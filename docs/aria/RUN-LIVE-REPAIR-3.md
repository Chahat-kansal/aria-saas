# RUN-LIVE-REPAIR-3 — "fix all of that" (18 Dec 2026)

Founder instruction: fix every defect the M21 batch 2/3 workers found. Four parallel workers
(security, whole-body writes, dead features, silent failures), each with follow-up rounds; reviewed,
live-schema-checked and gated in one place. ~110 files, ~45 new test files. One push.

## Summary for someone who has been away
1. Security holes closed: Google key fragment no longer sent to the browser; reel spending no
   longer trusts an is_admin flag from the request; an "internal" header that skipped login is
   gone; review requests and image generation need the cron secret; recipe import refuses
   internal addresses (incl. redirect hops); nine routes that let a request write any column
   (incl. business_id, api_key, chat_token) now use allow-lists of the live columns minus
   protected ones — every previously writable column still is (checked against information_schema).
2. Dead features now work: social-calendar scheduling, project-builder save (no duplicates),
   scheduled PDF reports (wrong column names + missing NOT NULL field), SMS alert settings,
   waste log, customer purchase history (no model call), Google review links (2 places),
   customer pages (queried columns that do not exist), Autopilot-style unchecked writes.
3. Social posts (founder's choice): one 9am publisher; approved + due = post; approve-with-a-time
   schedules; bulk-schedule counts as approved and is read as Melbourne time; posts more than
   24 h overdue are SKIPPED, not published — the 10 approved May 2026 posts will not go out.

## Verified against the live database (18 Dec)
widget_configs/recipes/reviews/support_tickets/pos_shelf_ticket_templates columns vs allow-lists
(0 missing) · visa_clients/applications/documents have agent_id, no business_id (0 client rows) ·
waste_log has no notes, waste_date NOT NULL no default · pos_sales has no customer_email ·
scheduled_pdf_reports uses send_hour_aest/page_path, created_by NOT NULL ·
agent_council_proposals has NO reviewed_at → removed from the approve/reject writes (they failed
on every decision; the error had been discarded).

## Gates
tsc 0 · vitest 2205/2205 (215 files) · eslint 0 errors on changed files · canon rail pass (3 new
findings fixed) · every fix has a test that went red when the fix was reverted (worker reports).
Input wall: 458 → 451 routes left.

## NOT verified
No route exercised over HTTP; nothing clicked through. The council claim uses a JSON-path filter
inside .or() that only a fake has run. Social publishing end to end has not run.

## PARKED (founder)
- Basiq nightly bank sync has never run (needs a cron auth branch on a bank-data route).
- Nightly-sync calls to daily-briefing, social/publish, social-suggest, weekly-order: user-session
  routes, no library function; briefing already produced elsewhere.
- Existing aria_scheduled_reports rows with send_at_hour ≠ 18 never send (data change).
- Possible double send of daily_summary rows (h08 + h20 senders).
- scheduled_pdf_reports keeps one page, not a list (needs a pages_allowed column).
- waste_log notes not stored (needs a notes column).
- Council: if the process dies mid-execution the "executing" flag stays until cleared.
- Model: project/generate allow-list still names claude-opus-4-5 (retires 22 Jan) — MODEL-2.
- Mutation-gated recipes/tickets PATCHes return 500 after a partial write; nothing rolls back.
