# RUN-LIVE-REPAIR-4 — defects found in M21 batch 4 (18 Dec 2026)

Three parallel workers + follow-up rounds; live-schema checked and gated in one place. One push.

## Summary for someone who has been away
1. **Cross-business access closed:** timesheet deletes (2 routes), supplier price-list deactivate,
   document generator (read another business's ABN/templates), staff documents (body chose the
   business), staff availability (could move another business's row), timesheet PATCH scope.
   Studio video refuses internal addresses. Feature queries only filter/group/order on known columns.
2. **Money correctness:** a pay run is approved exactly once — both approval paths now share one
   compare-and-set function, so year-to-date gross/tax/super is added once (no amount maths
   changed). Expenses: a missing list no longer wipes every expense; new rows save before old
   ones are removed.
3. **Things that never worked now do:** leave approve/reject (wrote a column staff_leave does not
   have — live-checked), POS invoice printing (never sent its business), the custom leaderboard
   feature (filter format the route never understood), supplier partnership applications (sent
   no name/email; now shows a real error if it fails).

## Live database checks (18 Dec)
staff_leave columns (no updated_at) and CHECKs (leave_type has no 'swap'; status has no
'declined') · business_expenses has no unique index besides id · 1 of 6 active businesses has no
user_active_business row for its owner (so document access = owner OR member).

## Also
- Roster publish: nothing is sent if the roster did not save; `notified` counts real sends; a
  thrown email fetch no longer aborts the loop.
- Chat/builder: unknown conversation → 404 (was: silently new); save failures shown in ChatWindow.
- Unchecked writes fixed in setup/progress, abn-lookup, share, instore/config, staff/roster,
  portal/schedule, onboarding-tour; their sale counts use status = 'completed' (RULE 6).
- Feature-builder prompt now tells the model to filter revenue on status = 'completed' (RULE 6).
- Leave routes: allow-listed writes; staff_id and swap_with_staff_id must be in the business.

## Gates
tsc 0 · vitest 2329/2329 (241 files) · eslint 0 · canon rail pass (3 findings fixed) · every fix
has a test that went red on revert. Input wall 393 → 391.

## NOT verified
No route exercised over HTTP; nothing clicked through; the leaderboard's grouped data is proven
only in a test.

## PARKED (founder)
- Shift swaps cannot work: leave_type CHECK has no 'swap', status CHECK has no 'declined' (DDL).
  No UI calls the swap routes.
- Partnership applications go to hello@ (not partnerships@); if Turnstile is on in production they
  fail with a visible "Verification failed" (page has no widget). Env not readable from here.
- Price-list POST: a failed item batch leaves the list with partial items (no rollback = deletion).
- PATCH /api/staff/payroll/[id] now adds YTD when it approves (before: never). No in-repo caller.
