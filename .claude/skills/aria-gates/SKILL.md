---
name: aria-gates
description: Full commit, push, build and CI rules for this repo (commit protocol, RULES 1, 3, 3a, 12). Load before the first commit or push of a session, or when a gate or CI run fails.
---

# Gates, commits and CI

Moved word for word from `CLAUDE.md` on 2026-12-29 to cut what every session loads. **Still binding.** Rule numbers are unchanged.

## 🚨 MANDATORY COMMIT PROTOCOL — follow for EVERY commit, NO EXCEPTIONS

This is the #1 cause of broken deploys. A build has broken and sat broken across multiple
commits THREE times — every single time because code was committed/pushed WITHOUT building first.

**Before EVERY git commit, in this exact order:**
```
1. npx tsc --noEmit        # MUST show zero errors. If errors → fix them, do NOT commit.
2. npm run build           # MUST complete successfully. If it fails → fix it, do NOT commit.
3. git add -A && git commit -m "..."
4. git push origin main
5. git log origin/main..HEAD   # MUST be empty. If not empty → push again.
```

> ⚠️ **Inside a mega-sprint, steps 4–5 are superseded by RULE 21 (2026-12-17):** commit per phase,
> push ONCE when the sprint's run ends. Outside a mega-sprint these steps are unchanged.

⚠️ **Step 3's `git add -A` is a known hazard in this repo** — it has swept ~94 junk files and 16 MB
of binaries into a commit. **Stage explicit paths instead.** There are 22 pre-existing untracked
files sitting in the tree right now; none of them belong in a commit.

**COMMIT GRANULARITY:**
- **Inside a mega-sprint: ONE COMMIT PER PHASE.** Never one per file, never one for the whole
  mega-sprint. (RULE 15.)
- **Outside a mega-sprint (ad-hoc prompt): ONE COMMIT PER PROMPT.** Complete all tasks in the
  prompt, then build ONCE, then make ONE commit.
- ❌ Never commit without running `npm run build` first
- ❌ Never push a commit that hasn't passed `npm run build`
- ❌ Never build on top of a commit you haven't verified builds

> The original wording of this rule was "one commit per prompt — multiple commits waste Vercel
> build quota." The quota rationale is **superseded**: Vercel is on the paid plan (RULE 4). The
> per-phase rule replaces it inside mega-sprints. Both are recorded so neither gets reinstated
> from an old paste as if the other never existed.

**COMMITS GO VIA `git push`, SO THE PRE-PUSH HOOK RUNS.** Confirmed 2026-08-17: pushes to this
repo emit `[pre-push] OK — canon-rail-guard clean, tsc 0 errors, unit tests green`. If a commit
ever goes through the **GitHub API** instead, the hook does **not** run — no canon rail, no tsc
gate, no vitest. In that case run all three manually and **state in your report that the hook did
not run.**

**At the END of every task/session:**
- Run `npm run build` one final time to confirm the whole thing is green
- Confirm `git log origin/main..HEAD` is empty (everything pushed)
- State explicitly: "Build verified green, all commits pushed."

If `npm run build` fails and you cannot fix it: STOP, do not commit, report the exact error.
A broken build that reaches `main` blocks ALL deploys including unrelated work.

---

## 🔒 RULE 1 — PUSH AND VERIFY AFTER EVERY COMMIT

After EVERY commit:
```
git push origin main
git log origin/main..HEAD   # MUST be empty — confirms push landed
```
Never end a session with unpushed commits. (Lesson: 31 commits once sat unpushed locally.)

> ⚠️ **Inside a mega-sprint, "after EVERY commit" is superseded by RULE 21 (2026-12-17):** one push
> per sprint, at the end of the run. "Never end a session with unpushed commits" still holds.

---

## 🔒 RULE 3 — VALIDATE BEFORE COMMIT

Before EVERY commit:
```
npx tsc --noEmit   # must be zero errors
npm run build      # must pass
npx vitest run     # must be green
```
If the build breaks, FIX THE ERROR — never remove the feature causing it (see RULE 0).

### 🔒 RULE 3a — `npm run check:live` IS THE LAST LINE OF EVERY SPRINT'S GATE LIST  *(S6, 2026-09-11)*

**"It built" is no longer the standard.**

The three gates above are STATIC. They prove the code compiles and matches patterns. **They do not
prove a feature does anything**, and every serious failure in this repo has had the same shape —
green build, dead feature:

| passed every gate | what was actually true |
|---|---|
| Stop generating shipped | the surface never destructured `cancel` — unreachable |
| four sprints shipped to `/ax` | nothing linked to `/ax`; the owner loaded the old page |
| provenance chain "connected" | 0 of 288 conversations carried a tier |
| the truncation rail wired into the gateway | it read fields that did not exist — `{hitCeiling:false}`, every call |
| the nightly council: 97 sessions, all `complete` | 2 proposals ever; agents blocked by RLS since 4 June |
| M13's own rail test | asserted the import existed, not that the function worked |
| M14's seven phases | not verified in a browser — no session |

```
npm run check:live     # one real question + one real proposed action, against a real build
```

It sends **one real Ask Aria question** and **one real proposed action** end to end against the
seeded fixture, then asserts the answer was grounded and the money gate held. A few cents a run.

**It is deliberately NOT in the pre-push hook** — it costs money and minutes, and a hook people
learn to bypass is worse than no hook. It is run by a human or by CI, on purpose.

**Three states, and the third one matters most:** ✓ passed · ✗ failed, with what was expected and
what was seen · **⊘ could not check** — no session, no credit, a skipped step. **A run that checked
nothing exits NON-ZERO.** Silence is not success.

Prerequisites: `.env.local` (loaded explicitly — Playwright does not load it), and a seeded fixture
(`npx tsx e2e/helpers/seed.ts`). Full detail, including every assertion and the shipped failure it
would have caught, is in `docs/aria/RUN-S6.md`.

**⚠️ THE WRAPPER'S REPORTED EXIT CODE IS NOT EVIDENCE — `BUILD_EXIT` in the log is** (or the process
exit read directly); when the two disagree, treat the gate as FAILED. *(2026-08-18: a backgrounded
build exited 1 while its task notification reported "completed (exit code 0)" — only the
`echo "BUILD_EXIT=$?" >> build.log` line was true.)*

---

## 🔒 RULE 12 — CI IS THE SOURCE OF TRUTH (from: CI-E2E-1)

**"Build green" now means CI green, not local.** `npx tsc --noEmit` and `npm run build`
passing on your own machine is necessary but no longer sufficient to declare a sprint done.

- ✅ Before declaring any sprint done: e2e (`.github/workflows/e2e.yml`, `typecheck` +
  `e2e-local` jobs) must be green on the pushed commit — check the Actions tab, not just
  your terminal
- ✅ A local `tsc`/`build` pass that hasn't been pushed and confirmed green in Actions is
  an unverified claim, not a finished sprint
- ❌ Never declare "build green" from local output alone once CI exists for this repo
- ❌ Never merge/consider done a PR with a red or pending required check

Full detail: see `.github/workflows/e2e.yml` header comment for required secrets and
`e2e/helpers/seed.ts` for the idempotent test-data seed (Sip test business).

### 🔒 RULE 12 AS AMENDED — SETUP-1, 2026-08-17. THIS PARAGRAPH IS THE OPERATIVE ONE.

The rule above describes the intended end state. It does not describe today, and applied literally
it would mean **no sprint since 10 July has been done** — which is not what has been practised. A
rule nobody can satisfy stops being a gate and starts being decoration, so it is amended here to
what actually enforces. This is deliberately an honest amendment rather than an arranged green
tick; see `docs/aria/CI-TRIAGE-2.md` for the full diagnosis.

**What actually enforces today:**

- **The pre-push hook — canon-rail-guard + `tsc` + unit tests.** Runs on every push, currently
  green. This is the real gate.
- **Canon Rail Guard in CI** — green, and genuinely enforcing since its trigger fix
  (SECURITY-RESIDUE-FIX-1 PART 2).
- **E2E `typecheck` job in CI** — green.

**What does NOT enforce today:**

- **`e2e-local` — KNOWN-RED. Never green since inception** (`43746e77`, 10 Jul 2026 — the commit
  that created the job; 200 of 200 `main`/push runs red). Cause: fixture/seed divergence plus
  stacked eras — see `docs/aria/CI-TRIAGE-2.md`. **It is NOT a gate on "done" until the fixture
  sprint lands.** Do not treat a red `e2e-local` as a blocker, and do not claim it as evidence of
  anything either.
- **Smoke Suite** — runs as of `d5df27d2` (SETUP-1 Phase 1). It had **never executed before that**,
  so **its first results are NEW INFORMATION, NOT REGRESSIONS.** Do not attribute them to whatever
  commit happens to surface them.

**What "done" means in the interim:** the **pre-push hook green**, plus **the phase's own proof,
stated in the report** (RULE 17). Nothing else is currently a gate. When the fixture sprint lands
and `e2e-local` goes green, this amendment is removed and the rule above resumes in full.

### ⚠️ LIVE CI STATE — measured 2026-08-17, not assumed

A 2026-08-17 paste claimed "GitHub Actions is billing-blocked, so nothing catches it server-side
either." **That is false and has been deleted.** Measured against the GitHub API:

| workflow | state | reality |
|---|---|---|
| Canon Rail Guard | active | **green** on every recent `main` push |
| E2E Tests · `typecheck` job | active | **green** |
| E2E Tests · `e2e-local` job | active | **RED on 40 of 40** examined `main`/push runs, back to 2026-08-04. No success in that window. |
| Smoke Suite | active | **0 runs, ever** |

4,628 workflow runs exist on the repo. Actions is running and is not billing-blocked.

**Two things this means, and they are the RULE 12 problem, not a footnote:**
1. `e2e-local` has been red continuously since at least 2026-08-04. Under this rule as written, no
   sprint in that window is "done". Either the job is genuinely broken (environment/secrets) and
   must be fixed, or the rule is being ignored. **Do not declare a sprint done on the strength of
   RULE 12 until this is resolved** — cite the actual run, not the rule.
2. **Smoke Suite has never executed.** `smoke.yml` triggers on `pull_request` only, and this repo
   pushes directly to `main`, so the trigger has never fired. This is failure pattern #1 below in
   its purest form: it exists, it is `active`, it looks correct, and it does nothing. RULE 13's
   claim that it "also runs in CI" is therefore **aspirational, not true today.**

---

## History of CLAUDE.md

Merged 2026-08-17 (SETUP-0). RULES 0–13 below are the originals, preserved intact; RULES 14–19
and the two lead sections were folded in from the SETUP-0 standing-rules document. Where the two
disagreed, the disagreement is recorded in place rather than silently resolved — see RULE 4
(superseded), RULE 8 (kept), RULE 12 (corrected against live data) and RULE 19 (number collision).
