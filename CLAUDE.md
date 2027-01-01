# CLAUDE.md — Aria OS Build Rules (READ FIRST, EVERY SESSION)

This file is automatically loaded into every Claude Code session. These rules are
BINDING and override any task instruction that conflicts with them.

**If a paste contradicts this file, this file wins — stop and say so.**

Shortened 2026-12-29 to save tokens. Nothing was dropped: detailed rules moved word for word to the
files in the table below and are equally binding. Rule numbers are unchanged. Keep this file under
200 lines; put new detail in the matching file.

## WHERE THE FULL RULES ARE

`.claude/rules/*` load by themselves when you open a matching file. They do **not** load for work done
only through SQL, MCP or shell commands, so read the file yourself first in those cases.

| Rules | File | Read it yourself when |
|---|---|---|
| Commit protocol · 1 · 3 · 3a · 12 | `/aria-gates` skill | **before the first commit or push of a session**, or when a gate or CI fails |
| 15 · 16 · 17 · 18 · 20 · 21 | `/aria-mega-sprint` skill | **at the start of every mega-sprint, before preflight** |
| 6 · 7 | `.claude/rules/data.md` | before writing any SQL or Supabase query |
| 10 · 10a | `.claude/rules/schema.md` | before any work that needs a table, column or migration |
| 8 · 11 · 19 | `.claude/rules/ai-models.md` | before adding or changing an LLM call or prompt |
| 4 | `.claude/rules/vercel.md` | before changing crons, functions or timeouts |
| 13 | `.claude/rules/smoke.md` | before changing auth, routing, middleware or RLS |
| Design system · design tools · local skills | `.claude/rules/ui.md` | before UI work |
| Open findings | `.claude/rules/open-findings.md` | before writing `aria_autopilot_actions.status` |

## WHAT YOU ARE WORKING ON

Aria OS — an AI business co-owner SaaS for Australian small businesses: **cafés, restaurants,
retail/liquor**. Warehouse is parked; do not build for it, do not count it as scope.

Next.js (App Router) on Vercel · Supabase Postgres with RLS · Anthropic · Stripe · **ClickSend for
SMS** · **Resend for email**. Solo founder, browser-only development. One test business:
Sip Café (`sip-ff5055`, business_id `ff5055a0-c351-4ada-817a-1804961035f3`).

The work is organised as **108 mega-sprints** in a fixed dependency order. You will receive one
mega-sprint per session. It contains numbered PHASES. **Each phase is its own commit.**

- `pwd` is `C:\Users\kansa\aria-saas-audit`. **NEVER** touch
  `c:\Users\kansa\Downloads\aria-saas-main\repo-worktree`.
- **The sale path is sacred.** POS never awaits a network call to complete a sale. No background
  work may block or slow it.

## 🔒 RULE 0 — UPGRADE ONLY, NEVER DOWNGRADE (overrides everything)

Every change must ONLY upgrade, improve, or add. NEVER downgrade, remove, simplify away,
stub, disable, or weaken any existing feature — not even accidentally, not even temporarily,
not even to fix a build error.

- ❌ NEVER remove/comment-out/stub working code to fix an error → fix the actual error
- ❌ NEVER delete a feature, tab, button, field, tool, or capability
- ❌ NEVER reduce limits, outputs, max_tokens, or returned fields
- ❌ NEVER replace a rich implementation with a simpler one
- ✅ If refactoring, the result must do EVERYTHING the original did, plus the improvement
- ✅ Every feature present today must still work tomorrow

**No refactoring, tidying, renaming, deleting, or "improving while I'm here."** Feeling the urge
is the signal to stop and report it, not to act.

**Use `str_replace` for edits to existing files.** Write a whole file only when creating it, or
when the file itself is the deliverable and the change is structural — and say so in the report.

**If a task seems to require a downgrade: STOP. Do not proceed. Output:**
`⚠️ BLOCKED: [task] appears to require downgrading [feature]. Not proceeding per RULE 0. Need guidance.`

Full detail: see UPGRADE_ONLY_RULE.md

## 🔒 RULE 2 — READ BEFORE EDIT

Before changing any code:
1. Read the full file you're editing
2. Read the DB schema for any table involved (see AUDIT_STATE.md)
3. Trace the A→B→C dependency chain (what calls this, what this calls)
Never edit blind.

## 🔒 RULE 5 — NEVER TOUCH THESE FILES

AnimatedBg, FlyToCart, CursorGlow, pos-sfx.ts, aria-voice-guide.ts
(Locked design/UX assets — leave exactly as they are)

## 🔒 GROUNDING AND ALLERGENS — from RULE 6, every surface

**GROUNDING-TEETH — no invented dollar or percentage figures, ever.** An honest "unknown" beats a
plausible number. This has already caused a real bug: a briefing computed every percentage against
a fabricated $999,999 target.

**ALLERGEN HARD RULE — no model output may answer allergen or dietary-safety questions on any
surface**, gated or disclaimed or not. Structured owner fields only. Same for prices and stock.

## 🔒 GATES IN SHORT — RULES 1, 3, 3a, 12, 21 (full text: `/aria-gates`)

- Before EVERY commit: `npx tsc --noEmit` = 0 errors · `npm run build` passes · `npx vitest run` green.
- Read the real process exit code (`BUILD_EXIT` in the log), never the wrapper's reported one.
- Stage explicit paths. Never `git add -A`: it has swept junk and binaries into commits.
- Mega-sprint: one commit per phase, ONE push when the run ends. Ad-hoc prompt: one commit, one push.
- After a push, `git log origin/main..HEAD` MUST be empty. Never end a session with unpushed commits.
- **Vercel spend (Chahat, 1 Jan 2027):** every build costs about US$0.28 and he is over budget. Vercel builds only `main`. A branch builds only if its newest commit message contains `[preview]`: leave it OFF by default, and use it once per batch, when Chahat is about to look. Batch pushes to `main`.
- `npm run check:live` is the last gate of every sprint. "It built" is not "it works".
- Commits go via `git push` so the pre-push hook runs. Never `--no-verify`.
- If the build fails and you cannot fix it: STOP, do not commit, report the exact error.

## 🔒 DATA IN SHORT — RULES 6, 7, 10 (full text: `.claude/rules/data.md`, `schema.md`)

- Many column names here are traps. Check `data.md` before using one from memory.
- Revenue = `pos_sales.status = 'completed'`, never `!= 'voided'`. Use `getRevenueSnapshot()`.
- Amounts are DOLLARS except `*_cents` columns.
- Server, cron and admin reads use `supabaseAdmin`. Always check `error`. `await` every write.
  `.maybeSingle()` unless the row is guaranteed. Never swallow an error as an empty result.
- Every business-data route verifies the user owns the `business_id`.
- **RULE 10a: you do not write schema.** DDL is applied by Claude in chat after the founder approves it.
  A migration file in git is not proof it ran in production.

## 🔒 MEGA-SPRINTS IN SHORT — RULES 15–18, 20 (full text: `/aria-mega-sprint`)

- Autonomous by default: decide with the standing decision table, do not wait for the founder.
- Preflight first. The code and live database win over any document.
- Every phase: scope, not-scope, verify with one mutation check, sibling sweep, commit, report.
- **PARK** anything touching schema, money, message wording, authorisation, personal data or deletion.
- Failure patterns to check: exists but does nothing · fix in the wrong file · report understates what
  exists · N copies drift · your own measurement is wrong.
- Write `docs/aria/RUN-<sprint-id>.md` as you go. Say what you did not do.

### NEVER, UNATTENDED — no exceptions, not even with a decision table

DDL · destructive SQL against production · key or secret rotation · `--no-verify` · committing with
tsc/build/vitest failing · sending real messages to real customers as a test · deleting rows ·
touching the worktree path · starting the next mega-sprint.

(The founder has since allowed starting the next mega-sprint. Conditions are in the skill.)

### HALT the run entirely only for

tsc or build not green within two attempts after reverting your own change · a rejected push or an
unreconcilable tree · any risk of data loss · the same failure across three different phases
(systemic). On halt: repo green and pushed at the last good commit, run log written, stop.

## 🔒 RULE 9 — FULL-SAAS-DEPTH

Every feature must match ~80% of the category leader + AI differentiation. No scaffolds,
no placeholders, no "coming soon" stubs shipped as if complete.

## 🔒 RULE 14 — PARALLEL SESSIONS: ASSUME YOU ARE NOT ALONE

Several Claude Code sessions may run on this repo at once, on separate branches.

- **Work only on your declared branch and your declared file domain.** Both are stated in your
  mega-sprint. If your work needs a file outside your domain, **stop and report** — do not take it.
- **Never assume `main` is what you branched from.** If you merge or rebase, re-run `tsc`, `build`
  and `vitest` against the combined result. "It was green on my branch" is not evidence after
  someone else merged.
- If the canon rail flags something you did not write (a merge can do this, and a **file move** has
  done it before on byte-identical code), **report it — do not `--no-verify` past it silently.** If
  a bypass is genuinely correct, say so explicitly in the commit message and in your report.

## VERIFICATION STANDARD — RENDERED OUTPUT, NOT JUST COMPILATION (mandatory)
A task is NOT done when it compiles. For anything user-facing, you must verify the ACTUAL rendered output:
- Hit the real endpoint (dev server or a service-role script) and paste the JSON/HTML response as evidence.
- Confirm the output is free of raw sentinels/tokens (e.g. `[DELIVERABLE:...]`, `[BRACKETS]`), `undefined`, `null` text, empty arrays where content is expected, or placeholder fallbacks.
- For UI components: confirm the component renders the intended content, not a degraded fallback path.
- The user should NEVER be the one to discover that the output is broken. If you cannot render/inspect the output in this environment, say so explicitly and list exactly what the user must check — do not silently mark done.
- "It builds" and "the DB row exists" are necessary but NOT sufficient. The rendered result is the deliverable.

## USING FEWER TOKENS

- Never read a file over ~1,000 lines whole. Use `node scripts/peek.mjs`:
  - `outline <file>` lists its functions and components with line ranges
  - `symbol <file> <name>` prints one of them
  - `table <name>` prints one table from `src/types/database.types.ts` (29,000 lines: never read it whole)
- RULE 2 still holds: before editing a big file, read the whole symbol you change, its imports, and every
  caller. The outline replaces reading unrelated parts, not understanding the change.
- **Every step re-reads the whole conversation, so steps cost more than output.** Measured 29 Dec 2026: about
  335K tokens re-read per step. Put related commands in one call, make all edits to a file in one pass,
  and send independent calls together. Do not narrate between steps.
- Look things up on the web only for facts outside this repo. Fetch the one official page, not five.
- Do not re-read a file, memory note or doc already in this conversation unless it changed.
- Send long command output to a log file, then read the errors and the exit code.
- Use the `Explore` agent (runs on Haiku) to locate code. Read the lines it points to before relying on them.
- At most 2 subagents at once unless the prompt asks for more.
- One mega-sprint per session. Start the next one in a fresh session from its run log.

## The prime directive
**Aria only ever gets better. Build up, never tear down.**
