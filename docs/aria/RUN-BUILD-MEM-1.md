# RUN — BUILD-MEM-1 · THE COLD BUILD NO LONGER FITS IN MEMORY

**Date:** 17 Dec 2026 · **Branch:** `main` · **Run by:** Claude in a cloud workspace (not Claude
Code on the founder's PC) · **Founder instruction:** "do 1 mega sprint and push that and see."

**Why this sprint and not the next index row:** at the start of this run no push to `main` could
deploy. The deployment for `3729433d` (RULE 21, a docs-only commit) was OOM-killed on Vercel after
24 minutes. Any other sprint pushed today would have met the same build. This sprint is not an
index row; it is the thing standing between every index row and production.

---

## THE ONE-SCREEN SUMMARY

**2 phases · 0 parked · 2 commits · 1 push (RULE 21).** One config flag and one guard test.

**The cold build died because one process was holding memory it no longer needed.** The webpack
compile ran in the main process, and the main process kept that memory while the lint and
type-check workers ran next to it. A cold type check of this repo is ≈ 5.6 GB on its own. Add the
two together on a 16 GB machine with no build cache and the kernel kills the build.

**The three things worth knowing:**

1. **The fix is `experimental.webpackBuildWorker: true` — nothing else.** No gate switched off
   (`ignoreBuildErrors` and `ignoreDuringBuilds` both still `false`, and now pinned by a test), no
   ceiling lowered, build script untouched. Same ceiling, one line apart: main process
   **2,411–4,768 MB → 113 MB** during the lint + types stage.
2. **⚠ IT HAD NOT BEEN SEEN GREEN ANYWHERE WHEN THIS FILE WAS PUSHED.** The whole build cannot run
   in the workspace this sprint ran in, with or without the fix (§0.4). It was verified stage by
   stage — compile, page data, 408/408 static pages, build traces (`BUILD_EXIT=0`), the cold type
   check (`TSC_EXIT=0`), lint (`LINT_EXIT=0`) — but never as one process tree. **The Vercel build
   of this push is the real test, and its result is NOT in this file** (the file was pushed before
   that build ran). It is in the founder's chat. The next sprint's first commit should record it
   here.
3. **⚠ THE TYPE CHECK IS 9% UNDER ITS CEILING — 5,598 MB against 6,144.** 1,622 of its 9,285 files
   are generated route types, so it grows with every route. When it crosses, **every cold build
   fails with a JS heap error, flag or no flag.** This sprint did not touch it. It needs its own
   sprint and a founder decision (Phase 1, "discovered" 1).

**Also not verified:** the Sentry-wrapped config path, which only exists when
`SENTRY_AUTH_TOKEN` is set. See Phase 1, "NOT done".

---

## PHASE 0 — PREFLIGHT: WHERE THE MEMORY GOES

No table is touched by this sprint. No schema, no route, no response shape, no LLM call.

### 0.1 · The failure, read from Vercel — not inferred

| | |
|---|---|
| deployment | `dpl_BzqRcN3hA9rozhHeWDcTewbM16Qx` · commit `3729433d` · production |
| machine | `Build machine configuration: 8 cores, 16 GB (Enhanced Build Machine)` |
| cache | `Previous build caches not available.` |
| runtime | Node `v24.24.0`, npm `11.21.3` (project setting `24.x`) |
| last log line | `Linting and checking validity of types ...` at 316 s — then silence for 1,129 s |
| end | 1,445 s · `errorCode: out_of_memory` · `Command "npm run build" exited with SIGKILL` |
| live site | unaffected — `ariaos.site` still resolves to `dpl_cec2SA31J87XWsf22LcdLwvRMxgK` (`bfebf4c7`, 25 Oct) |

The previous two builds (25 Oct) took 6.3 and 6.6 minutes on the same machine class. The code
compiled in this failed build is the same as theirs: `3729433d` changes `CLAUDE.md` only.

### 0.2 · What is different: the build was COLD

`node_modules/next/dist/lib/typescript/runTypeCheck.js` (14.2.35), lines 41–53: when `tsconfig`
has `incremental` and a cache dir exists, the in-build type check runs incrementally from
`.next/cache/.tsbuildinfo`. That file lives in the build cache Vercel restores. With the cache gone
the type check is a full one.

**A full type check of this repo is large — measured, cold, standalone:**

```
node --max-old-space-size=7000 node_modules/typescript/bin/tsc --noEmit \
     --tsBuildInfoFile /tmp/cold.tsbuildinfo --extendedDiagnostics
Files:        9285          (1,622 of them generated under .next/types)
Memory used:  5732402K      (≈ 5,598 MB)
Total time:   167.68s       peak RSS 5,652 MB       TSC_EXIT=0
```

### 0.3 · Why the main process matters

`next.config.mjs` defines a custom `webpack` function. `next/dist/build/index.js:939`:

```js
const useBuildWorker = config.experimental.webpackBuildWorker
  || config.experimental.webpackBuildWorker === undefined && !config.webpack;
```

So here the compile runs **in the main process**, and the main process is still alive — holding
that memory — while it waits on the lint and type-check workers.

### 0.4 · Measurements (8 GB cloud workspace, Node 22.23.5, `.next` deleted before every run)

RSS sampled every 5 s across all `node` processes. "Ceiling" is `--max-old-space-size`, which
every child inherits through `NODE_OPTIONS`.

| # | fix | ceiling | exit | died in | main RSS during lint+types | peak, all processes |
|---|---|---|---|---|---|---|
| 1 | no | 6144 (`npm run build`) | 137 | compile | not sampled | not sampled |
| 2 | no | 4608 | 137 | lint + types | not sampled | not sampled |
| 3 | no | 3072 | 137 | lint + types | not sampled | not sampled |
| M | **no** (mutation, §1) | 3072 | 1 · worker SIGKILL | lint + types | **2,411 – 4,768 MB** | 5,956 MB |
| 4 | yes | 6144 (`npm run build`) | 1 · build worker SIGKILL | compile | — | not sampled |
| 5 | **yes** | 3072 | 1 · type-check worker hit the JS heap limit | types (lint had finished) | **113 MB** | 4,446 MB |
| 6 | yes | 4608 | 1 · worker SIGKILL | lint + types | 100 MB | 5,901 MB |
| 7 | yes | 3584 | 1 · type-check heap limit | types | — | 4,540 MB |
| 8 | yes | 4608, `--no-lint` | 1 · type-check heap limit | types | 100 MB | 5,147 MB |
| 9 | yes | 4608, `--no-lint`, type check off **locally only** | **0** | — · page data, 408/408 static pages, build traces all ran | — | 5,396 MB (compile) |

Reading it:

- **Runs M and 5 are the pair that matters** — same ceiling, same tree apart from one line. Without
  the flag the main process sits on 2.4–4.8 GB through the lint + types stage and the kernel kills
  a worker. With it, main is 113 MB and the only thing left over the ceiling is the type check
  itself.
- **Runs 5, 7 and 8 bracket the type check** from below (> 4,608 MB); §0.2 pins it at ≈ 5,598 MB.
- **This workspace cannot run the whole build in one go, with or without the fix.** At the scripted
  6,144 ceiling the compile stage alone is killed here (runs 1 and 4); below ~5.7 GB the type check
  cannot finish (runs 5, 7, 8). Workers are killed at roughly 5.9 GB sampled, so the usable limit is
  lower than the 8 GB `free` reports. That is a fact about this workspace, not about the fix.

### 0.5 · The arithmetic for the 16 GB machine

Before: main (compile memory, lazily up to the 6,144 ceiling) + type check ≈ 5.6 GB + lint
(0.8 GB at a 3 GB ceiling, 2.2 GB and still growing at 4.6 GB) → **over 16 GB is reachable**, and
it was reached.
After: main ≈ 0.1 GB + type check ≈ 5.6 GB + lint ≤ a few GB → **well under 16 GB.**
⚠ That is arithmetic from workspace measurements. It has not been observed on Vercel yet — the
push at the end of this run is the observation.

### 0.6 · What the sprint premise got wrong

| assumed going in | measured |
|---|---|
| "the build needs a bigger machine or a lower ceiling" | neither. One process was holding memory it no longer needed. |
| "8 GB of workspace" | workers die at ≈ 5.9 GB sampled. |
| "tsc passes here in 3.5 min, so the type check is cheap" | that first run was before any build, so `.next/types` did not exist. With the 1,622 generated route-type files it is 9,285 files and ≈ 5.6 GB. |

```
PHASE 0 — preflight
  files changed        docs/aria/RUN-BUILD-MEM-1.md (new)
  sibling sweep        n/a — measurement only
  mutation check       n/a
  gates                tsc 0 · vitest 1926/1926 (150 files) · build: see §0.4, not runnable whole here
  NOT done, and why    nothing fixed in this phase by design
  discovered           the type check is 9% under the 6,144 ceiling — see Phase 1 "discovered"
```

---

## PHASE 1 — THE FIX AND ITS GUARD

**SCOPE.** `next.config.mjs`: `experimental.webpackBuildWorker: true` (+4 lines, 3 of them the
comment). `src/lib/ops/build-memory.test.ts`: three assertions against the **loaded config
object** — the predicate Next itself applies, the reason the flag must be explicit, and the two
static-analysis gates still on.

**NOT-SCOPE.** The 6,144 ceiling. The build script. `tsconfig`. The Vercel machine type. ESLint's
132 warnings. Splitting the type check out of the build. Anything in `src/` that is not the test.

### 1.1 · Mutation checks

**The real one — the build, not the test.** Flag removed, everything else identical, 3,072
ceiling (run M): main process 2,411–4,768 MB through lint + types, a worker SIGKILLed,
`BUILD_EXIT=1`. Flag back (run 5): main 113 MB in the same stage.

**The guard.** `npx vitest run src/lib/ops/build-memory.test.ts`:

| tree | result |
|---|---|
| fix in | 3 passed |
| `webpackBuildWorker: true` line deleted | **2 failed**, 1 passed |
| `ignoreBuildErrors: true` | **1 failed**, 2 passed |
| restored | 3 passed |

### 1.2 · Report

```
PHASE 1 — the fix and its guard
  files changed        next.config.mjs (+4) · src/lib/ops/build-memory.test.ts (new, 60)
                       · docs/aria/RUN-BUILD-MEM-1.md
  sibling sweep        next.config.* files: 1 (this one). Places that run a build: 4
                       (package.json, e2e.yml, smoke via its Playwright webServer,
                       playwright.check-live.config.ts) — all read this config, 0 changed.
                       Other mentions of the flag in the repo: 0.
  mutation check       build: main 2,411–4,768 MB + SIGKILL without the flag, 113 MB with it.
                       guard: 2 red / 1 red on the two mutations, green either side.
  gates                tsc 0 (run with .next/types present) · vitest 1929/1929, 151 files
                       · lint LINT_EXIT=0 (0 errors, 132 warnings)
                       · build: run 9 BUILD_EXIT=0 with lint and the type check run as their
                         own processes — `npm run build` AS SCRIPTED NOT RUN TO COMPLETION,
                         it cannot be in this workspace (§0.4)
                       · pre-push hook: runs at the push
  NOT done, and why    below
  discovered           below
```

### 1.3 · NOT done, and why

- **A whole `npm run build`, green, in one process tree.** Not possible in this workspace. This is
  the gap the Vercel build closes or exposes.
- **The Sentry-wrapped path.** `next.config.mjs` exports `withSentryConfig(...)` only when
  `SENTRY_AUTH_TOKEN` is set. The workspace has no token, and the Vercel connector returned 403 on
  the project's env list, so it is **unknown whether production builds take that path at all**.
  Next's own docs say of the build worker: "This feature may not be compatible with all custom
  Webpack plugins." `@sentry/nextjs` 10.52.0 contains no reference to `webpackBuildWorker` either
  way. If the deploy fails in the compile stage with a Sentry stack, this is why.
- **`check:live`** — ⊘ could not check. Needs `.env.local`.
- **Rendered output.** Nothing user-facing changed. Run 9 generated 408/408 static pages; no page
  was opened in a browser.
- **Node 24.** Every measurement here is on Node 22.23.5. Vercel builds on 24.24.0.
- **The ceiling.** Left at 6,144 on purpose — raising it changes memory behaviour on the founder's
  PC, which was not measured, and this run was asked for one fix.

### 1.4 · Discovered — things that change a later sprint

1. **⚠ The type check will outgrow its ceiling.** 5,598 MB used, 6,144 allowed. Options, none
   chosen: raise the ceiling (cheap; needs the PC's RAM checked first) · run the type check as its
   own step before `next build` (moves a gate — founder's call) · TypeScript project references ·
   stop type-checking the generated `.next/types` files (weakens a check — founder's call).
2. **Deploys depended on the build cache surviving.** Any cache loss reproduces a cold build. Until
   this sprint that meant a dead deploy, and nothing would have said so until the next push.
3. **This project builds on Vercel's Enhanced machine (8 cores, 16 GB).** The failed build ran
   24 minutes on it.
4. **The wrapper misreported 9 of 10 background builds today** as "completed (exit code 0)" while
   their logs read `BUILD_EXIT=137` or `BUILD_EXIT=1`. RULE 3a holds: only the log line is evidence.
5. **`react-zxing@2.1.0` declares `node ^18 || ^20 || ^22`**; the deploy installs it on 24.24.0
   (`EBADENGINE` in the deploy log). Observation only.
6. **`playwright.check-live.config.ts` builds with `npx next build` directly**, so without the
   scripted ceiling. Unchanged, not assessed.
7. **This cloud workspace kills workers at ≈ 5.9 GB sampled.** A future unattended run here cannot
   use a local `npm run build` as its gate until discovered-1 is dealt with.
