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
