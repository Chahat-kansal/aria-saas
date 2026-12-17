# RUN — LIVE-REPAIR-1 · 18 Dec 2026

## One-screen summary (written for someone who has been away)

**Phases done: 3 · parked: 2 · commits: 3 code/docs commits, pushed once with the two docs commits waiting from earlier.**

The three things you most need to know:

1. **A daily decision card was being thrown away, and now is not.** The parallel briefing wrote its "review recommended" card with priority `medium`; the database only accepts `urgent | important | routine`, so the card was rejected every morning and nobody saw an error. Fixed at the single place every decision is created. **You will now start seeing that card** on businesses whose briefing triggers it.
2. **Three frames that run generated HTML could act as the logged-in owner, and now cannot.** The builder preview and both "live render" blocks in Ask Aria ran scripts on Aria's own origin. A real-browser attack test proves the old setting leaked the owner's storage and cookie and the new one does not (16 of 16 checks). Generated pages keep working: they get an in-memory stand-in for storage.
3. **The model change from yesterday is proven live.** 5 successful `claude-sonnet-4-6` calls at 15:00 UTC on 17 Dec, 0 failures, and no call to the retired model since.

Still broken and **not** fixed here: the Gemini fallback has no prepaid credit (yours to top up), and one 400 error inside the 20:00 UTC council job whose source I did not find (parked below with everything learned).

---

## Preflight — measured 17–18 Dec, not assumed

| Check | Source | Result |
|---|---|---|
| AI calls, last 24 h | `aria_ai_calls` | haiku 18 ok / 0 fail · `claude-sonnet-4-6` 5 ok / 0 fail · gemini-2.5-flash 1 ok / 1 fail |
| Sonnet since 17 Dec 00:00 UTC | `aria_ai_calls` | only `claude-sonnet-4-6`: 5 rows, all `success = true`, 15:00:57–15:01:00 UTC |
| Priority constraint | `pg_constraint` | `aria_autopilot_actions`: `priority = ANY('urgent','important','routine')` |
| Production errors, 26 h | Vercel runtime logs | `/api/cron/generate-briefings` ×2: `[createDecision] insert failed parallel_review … "aria_autopilot_actions_priority_check"` (17 Dec 15:00–15:01 UTC, on the current deployment) |
| 20:00 UTC job, 16 Dec | Vercel runtime logs | `400 Request Header Or Cookie Too Large` at 20:00:11 · Gemini 402 "prepayment credits are depleted" at 20:00:38 · a `PAYMENT DRIFT` report for a test business (3 seeded sales with no payment rows) |
| Frames with a sandbox | grep of `src` | 11 iframes, 7 with `sandbox`; 3 carried `allow-scripts allow-same-origin` |

**The document was a report too.** The plan (C-G) named one unsealed frame. The sweep found three.

---

## PHASE 1 — a decision is no longer lost to the priority constraint
- **files changed:** `src/lib/decisions/priority.ts` (new, +26) · `src/lib/decisions/priority.test.ts` (new, +95) · `src/lib/decisions/createDecision.ts` (+6 −1)
- **what:** `createDecision` now passes every priority through `normalizeDecisionPriority`: urgent/critical/high → `urgent`, important/medium → `important`, anything else → `routine`, absent stays absent. It is the mapping `aria/brain.ts` and the cashup and stocktake routes already apply by hand; no call site was edited.
- **sibling sweep:** 7 `createDecision` call sites pass a priority (cashup, stocktake, polls, run-manager, brain, parallel-orchestrator) — all covered by the rail. 7 direct-insert `priority` hits checked: 0 send a word outside the constraint (the two CLV hits are inside `action_data`, not the column).
- **mutation check:** old line put back → 2 of 7 tests red (the fake database rejects the word exactly as the real constraint does). Restored → 7 green.
- **gates:** tsc 0 · vitest 1939/1939 (153 files) · eslint 0 · build not run locally (see RUN-BUILD-MEM-1; Vercel is the build check)
- **commit:** `745bc47`
- **NOT done, and why:** not exercised against the live database from here (no keys in this workspace). The proof on production is the absence of the `insert failed parallel_review` line after the next 15:00 UTC briefing run.
- **decision taken under the standing table:** two plausible fixes (edit the one caller, or map at the writer) → took the writer, because the next caller with model-worded priority would otherwise fail the same way (failure pattern 4).

## PHASE 2 — frames that run generated HTML no longer share Aria's origin
- **files changed:** `src/lib/security/sealed-frame.ts` (new, +55) · `src/lib/security/sealed-frame.test.ts` (new, +104) · `scripts/seal-attack-check.ts` (new, +149) · `ProjectBuilder.tsx` (+4 −2) · `aria/BlockRenderer.tsx` (+3 −2) · `dashboard/BlockRenderer.tsx` (+3 −2) · `package.json` (+1: `check:seal`)
- **what:** the three frames use shared constants (`allow-scripts` for the live-render blocks; `allow-scripts allow-forms allow-modals` for the builder preview). `sealHtml()` puts an in-memory `localStorage` / `sessionStorage` / `document.cookie` stand-in ahead of the page's own scripts, installed only where the real one throws.
- **sibling sweep:** 11 iframes in `src`; 7 have a sandbox; 3 fixed; 4 already sealed (`PreviewPanel`, `share/output`, two in `ask-aria/classic`); 0 left. No parent code reads `contentDocument` / `contentWindow` on the three, and the Ask Aria system prompt already requires live-render data to be embedded, not fetched.
- **real-browser proof (`npm run check:seal`, Chrome): 16/16.** Sealed, both delivery modes: the frame still answers by `postMessage`; cannot read the owner's storage; cannot read the parent document; the owner's cookie does not reach the API; storage stand-ins work. **Legacy flags, which are the mutation check:** the hostile page read the owner's storage and sent the owner's cookie, in both blob and srcdoc.
- **unit rail (runs in the hook):** 10 tests, including a sweep of `src` for scripts + same-origin on any sandbox. Mutation: legacy flags back on the builder frame → 1 red, naming the file and line. Restored → 10 green.
- **gates:** tsc 0 · vitest 1949/1949 (154 files) · eslint 0 errors
- **commit:** `fe0056b`
- **NOT done, and why:** not clicked through in the logged-in app (no session here) — check a live-render answer and the builder preview once on your side. The page CSP `frame-src` (`'self' blob: data: https: http:`) was **not** touched: it is a security header on every page and belongs in its own change with the smoke suite. No auth, middleware or RLS code changed, so RULE 13's smoke suite was not required and was not run.
- **why this was done unattended:** founder requirement of 18 Dec ("we need everything sealed") and "Run now". It removes a power from generated content; it does not change who is authorised to do anything.

## PHASE 3 — rules and records
- **files changed:** `CLAUDE.md` (RULE 20: "starting the next mega-sprint" superseded by his 17 and 18 Dec instructions, old wording kept visible) · this log · the index (R-D and C-G brought up to date)
- **commit:** see git log (docs)

---

## PARKED

### P-1 · `400 Request Header Or Cookie Too Large` inside the 20:00 UTC council job
- **Seen:** 16 Dec 20:00:11 UTC, request `…eb28cf3622e1`, `/api/cron/dispatch/h20`. The dispatcher reported all four jobs `ok: true` — so whatever failed swallowed its own error.
- **Narrowed to:** `council-session` (it starts at about 20:00:09, after `send-scheduled-reports` finished in 1.6 s; the CLV agent's model call follows at 20:00:14). Something in the first agents sends a request whose headers or URL are too large and logs the raw HTML reply.
- **Ruled out:** the unbounded `.in('sale_id', …)` lists in `reorder-agent.ts` and `inventory-financing-agent.ts` — today only 21 sales exist in the last 90 days, so those URLs are small. **They are still a latent failure** for any venue with real volume (5,000 ids ≈ 185 KB of URL) and discard their errors (RULE 7). `menu-engineering-agent.ts` and `clv-agent.ts` already chunk.
- **Not found:** the line that logs the HTML. No `.text()` logging in `src/lib/agents`; the three route files make no outbound `fetch`.
- **Next step:** read tonight's 20:00 UTC run at all log levels around the error, then follow `runCouncilSession` agent by agent. Fix the unbounded `.in()` lists with one chunking helper in the same sprint (34 `.in('sale_id'` sites exist in `src`; 4 in the agents folder).

### P-2 · Gemini fallback out of prepaid credit — founder action
- 16 Dec 20:00:38 UTC: `Gemini 402 … prepayment credits are depleted`. 1 ok / 1 fail in the last 24 h. When Anthropic also fails, an owner gets no answer. Needs a top-up; nothing in code fixes it.

---

## Discovered — changes a later sprint
- **`reconciliation` reports seeded test sales as incidents every night** (3 sales, $22.50, no payment rows, business `…000001`). Either the seed should write payments or test businesses should be skipped. Not touched.
- **`reorder-agent.ts` and `inventory-financing-agent.ts` filter sales with `.neq('status','voided')`**, which RULE 6 says counts drafts and refunds as sales. Not touched (RULE 0: no "while I'm here").
- **`cron_runs` records only four crons** (daily-briefing-submit, marketing-automations, xero-sync, nightly-sync). The dispatcher jobs are invisible to it — M69's "cron_runs has no watcher" is wider than stated.
- **`[base-agent] claudeStructured parse failed`** at 20:00:17 on 16 Dec: an agent's structured reply came back as prose and was dropped.
- **The plan's status marks are unreliable** (census, 18 Dec): work recorded as shipped but marked not started (M61, M117, M196, M201). A status pass against code and database should precede any estimate.
