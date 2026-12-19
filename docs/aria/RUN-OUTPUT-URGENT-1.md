# RUN-OUTPUT-URGENT-1 — deliverable privacy, grounding, honest failure (19 Dec 2026)

Local commits only (coordinator instruction: never push). Another worker had uncommitted brain-file
changes in the tree; none of them were touched or staged — every commit names its paths explicitly.

**Build gate:** `npm run build` cannot complete in this sandbox — the Next build worker is killed for
memory (SIGKILL at 6 GB heap, SIGABRT heap-OOM at 4.5 GB; box has 7 GB, no swap). Not caused by these
changes. Gates actually run per item: `tsc --noEmit` 0, full `vitest`, eslint on changed files,
canon-rail-guard on the commit. **The build must be run on a bigger machine / CI before push.**

## ITEM 1 — deliverable PDFs private

- Live check (vercel.com/docs/vercel-blob/private-storage, read 19 Dec 2026): Vercel private blobs
  need a separately-created PRIVATE Blob store and `@vercel/blob` >= 2.3. Repo pins ^0.23.4 and its
  store is public → not used.
- Live check (storage.buckets): bucket `reports` exists, `public=false`, allows `application/pdf`,
  and aria-tools.ts already uploads to it with the service role. **No DDL / storage policy needed.**
- New PDFs → `reports/deliverables/<business_id>/<output_id>.pdf`; `pdf_url` stores
  `/api/aria/deliverable-pdf/<id>`; new GET route resolves the signed-in user's business server-side,
  requires the row to belong to it (404 otherwise) and 302s to a 60 s signed URL, `Cache-Control:
  private, no-store`.
- Email attachment paths (deliverable-email route, aria-intelligence cron) read bytes server-side
  (`readDeliverablePdf`) instead of `fetch(pdf_url)` — a relative path would have broken them.
- `pdf_url` update error is now checked (was discarded).
- Consumer test: POST response `pdf_url` is still a string the client `window.open`s; a relative
  same-origin path works in old cached bundles too. `canopy_saved_reports.pdf_url` stores the same
  stable path (owner-checked), which no longer expires/leaks. Proceeds.
- **Legacy:** 5 of 49 `aria_task_outputs` rows carry a public `*.public.blob.vercel-storage.com`
  URL. Left untouched (links keep working). Deleting/moving those blobs = PARK (deletion, founder).
- Sweep: 25 other `access: 'public'` Vercel Blob uploads in src. Business-data-class ones (not fixed,
  outside this item's domain): invoices/[id]/pdf, invoices/send (PDF + HTML), wholesale
  generate-invoice (PDF + HTML), reports/weekly-generate, lib/reports/weekly-cron (weekly report
  PDFs), compliance/upload, visa/upload, audit-checks/photo, upload (generic). Media/social/community
  ones are intended to be public. Also `aria-tools.ts generate_pdf` already uses the private bucket.
- Test: `src/lib/aria/deliverable-pdf.test.ts` (5). Mutation: storing a public blob URL instead of
  the app path → 3 red.

## ITEM 2 — GROUNDING-TEETH in deliverables + RULE 6 revenue filters

- `deliverables.ts fetchDashboardData`: 7-day / 30-day revenue and the two prior periods now come
  from the canonical `getRevenueForRange()` (status='completed', AEST). The 7-day rows (for the
  per-day series) use `.eq('status','completed')`. `Promise.allSettled → []` (a failed read rendered
  as $0.00) replaced by checked errors that throw.
- Scorecard sparklines = the seven real business days (revenue, tx, avg ticket on days with sales).
  Low-stock has no history → no sparkline ("No daily history recorded for this figure").
  Avg ticket with zero sales renders "Unknown", not $0.00.
- Comparison: "Avg week (last 30 days)" = 30-day revenue × 7/30 (exact, was /4.3); "Previous 7 days"
  and "Previous 30 days" are real prior windows (were rev30/4.3×0.92 and rev30×0.88 labelled
  "(est.)"). A $0 baseline renders "No baseline", never "+0%". Labels say "Last 7/30 days" (they
  were "This week"/"This month" over rolling windows).
- `.neq('status','voided')` → `.eq('status','completed')` + error read: deliverables.ts ×6,
  aria-tools.ts ×9 (audit's 4 at 1317/1389/1597/1640 + same-function siblings 642, 1346, 1348, 1373,
  1420 and the `pos_sales.status` join at 1621), parallel-tasks.ts ×1 (+ timesheet error read).
- Sweep: 1 `neq voided` left in aria-tools.ts:820 — the SQL-GUARD generic `query_business_data`
  listing filter (applied only when the model gives no status). Changing it hides refunds/drafts
  from a "list sales" query — a behaviour decision, not a revenue sum; listed, not changed.
  Repo-wide `neq('status','voided')` remainder outside these 3 files not touched (other domains).
- Not done: `fetchDashboardData` top-products still uses `pos_sale_items.unit_price × quantity`
  without a sale-status join (includes items of voided/draft sales) — pre-existing, needs a join;
  listed for the next pass.
- Test: `src/lib/aria/deliverables-grounding.test.ts` (5). Mutation: fabricated sparks + ×0.88
  baseline + neq filter restored → 3 red.
