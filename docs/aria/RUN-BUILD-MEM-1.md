# RUN — BUILD-MEM-1 · THE COLD BUILD NO LONGER FITS IN MEMORY

**Date:** 17 Dec 2026 · **Branch:** `main` · **Run by:** Claude in a cloud workspace (not Claude
Code on the founder's PC) · **Founder instruction:** "do 1 mega sprint and push that and see."

**Why this sprint and not the next index row:** at the start of this run no push to `main` could
deploy. The deployment for `3729433d` (RULE 21, a docs-only commit) was OOM-killed on Vercel after
24 minutes. Any other sprint pushed today would have met the same build. This sprint is not an
index row; it is the thing standing between every index row and production.

<!-- SUMMARY-PLACEHOLDER -->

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
