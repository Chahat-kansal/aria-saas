# RUN-FIX-SWEEP-B — follow-up sweep after FIX-MOBILE-2 / FIX-HONESTY-1

_Summary is written at the end of the run (top of file)._

Branch `fix-sweep-b` from `main` @ `8459a98`, worktree `/home/claude/wt/sweep-b`. **Not pushed** (coordinator merges).
Inputs: `docs/aria/RUN-FIX-MOBILE-2.md` and `docs/aria/RUN-FIX-HONESTY-1.md` (their "listed for a later sweep" / parked
rows), `/home/claude/reports/Phone audit of every page.md`. Out of domain: Ask Aria / brain / API routes (another agent),
payroll (another agent). Reused helpers: `src/lib/ui/load-json.ts`, the `m-*` phone classes in `globals.css`.

## Gates used, and what they are worth

- **tsc:** the whole-repo `npx tsc --noEmit` (6 GB heap) was **kernel-killed (exit 137)** on the first try — another agent's
  whole-repo tsc (`wt/sweep-a`, ~3 GB RSS) was running on the same 8 GB box. Each phase is gated by a **scoped typecheck**
  (`/tmp/sb-scoped.sh`): a temporary tsconfig extending the real one, rooted at every `.ts/.tsx` changed on the branch,
  tsc following their full import graphs. **Mutation-proven:** a deliberate type error in a probe file → exit 2, error
  reported. It cannot see a file not reachable from those roots. Full tsc is retried at the end (see bottom).
- **vitest:** the full suite after every phase.
- **eslint** on every changed file; **canon-rail-guard** `--working-tree` before each commit.
- `npm run build` skipped on instruction. Nothing pushed, so the pre-push hook did not run. No DDL. No production writes.

## P1 — loaders that swallowed errors or hung (community profile, marketer, ad network, shift reports)

Pages touched: `/dashboard/community/profile`, `/dashboard/community/marketer`, `/dashboard/ad-network`, `/dashboard/shift-reports`.

- **community/profile:** both reads go through `loadJson` (`Promise.allSettled`). A failed profile read shows the error +
  Retry instead of a permanent "Loading…" or the false "No active business found." The route's own `No business` answer
  still shows that empty state. Highlights failing alone no longer hides the profile — a note + Retry sits in the Highlights card.
- **community/marketer:** an error reply has no `drafts`, so it used to become `[]` and show "No drafts yet — tap Draft this
  week". Now: error + Retry, "not because there are none".
- **ad-network:** a failed read showed "No campaigns yet" and **Revenue this month A$0**. Revenue is now `null` until read,
  shown "—"; the three counts show "—" while loading or failed; error + Retry in the list.
- **shift-reports:** three reads — list (`finally` only, no catch: an error reply became "No shift reports yet."), labour
  card (`.catch(() => {})` → empty card), staff hours (`.catch(() => setStaffLoading(false))` → "No timesheets in this
  window."). All via `loadJson`, each with its own error + Retry, cancelled on unmount. Phone layout on the same page
  (item 2, done here so the file is touched once): labour stat row `m-stat-row`, both tables `m-table-scroll`, shift detail and
  compare panes `m-stack`.
- **Test:** `src/lib/ui/loader-sweep.test.ts` — source rail over the four pages (comments stripped): each URL is read through
  `loadJson`, Retry present, the swallow shapes gone, ad-network revenue starts `null` and renders "—". 21 tests.
- **Mutation:** restored `ad-network/page.tsx` from `main` → **4 red**; restored → green.
- **Sweep:** `.catch(() => {})` / `.then(r => r.json())` on GET reads across `src/app/dashboard/**`: see P2/P5 notes — this phase
  fixed the four named pages only. Writes on these pages that still discard errors (listed, not changed — they are writes, and
  changing write semantics is beyond a loader sweep): marketer `setStatus`/approve-all/edit/delete/rules PUT (`await fetch`
  without checking `ok`), community/profile `deleteHighlight` (optimistic, `.catch(() => {})`), ad-network status/delete,
  shift-reports `runAnalysis` (`.catch(() => null)` → button just stops spinning).
- **Gates:** scoped tsc 0 · vitest 438 files / 3,600 tests green · eslint 0 · canon rail pass.
