# RUN-BRAIN-7 — sealed sandbox runtime

Branch `brain-7-sandbox` (worktree `/home/claude/wt/sandbox`), from `main` @ `4164869`.
Autonomous run, 20 Dec 2026. **Not pushed** (coordinator merges). No DDL. No secrets added.

## SUMMARY — for someone who has been away all day

**4 of 4 phases done, 0 parked. 4 commits on `brain-7-sandbox`, not pushed.** Everything is
**inert** until `ARIA_SANDBOX=1`; production behaviour is unchanged.

What exists now: a sealed Vercel Sandbox runner (`src/lib/sandbox/`) — one VM per business per
job, network `deny-all` set at creation (DNS included), non-persistent, no secrets, always
stopped, every run logged to `aria_ai_calls` with a cost estimate; a recipe + script that bakes
Chromium, fonts (Inter/Fraunces/Noto), pptxgenjs/docx/exceljs/ECharts, Typst and pandas/matplotlib
into a snapshot; ledger.json injection and private copy-out to the `reports` bucket served only via
`/api/aria/sandbox-output/<runId>/<name>` (owner-checked, 60 s signed URL); an HTML→PDF+PNG render
path and a live smoke script.

**The three things the founder needs to know**
1. **Nothing ran on a real Vercel Sandbox yet** (no Vercel credentials in this session). To switch
   on: enable Sandbox on the Vercel team (Pro), `vercel link && vercel env pull`, run
   `ARIA_SANDBOX=1 npx tsx scripts/sandbox-build-image.ts --yes`, set the printed
   `ARIA_SANDBOX_SNAPSHOT_ID`, run `scripts/sandbox-smoke.ts`, and only then set `ARIA_SANDBOX=1`
   on Vercel. Step-by-step: `docs/aria/SANDBOX-IMAGE.md`.
2. **Cost is small:** ~$0.0016 per one-minute render (≤ $0.005 upper bound); build once ≈
   $0.10–0.35; snapshot storage $0.08/GB-month (under $1/month expected). Pro usage draws on the
   $20/month credit first. Rates read 19 Dec 2026.
3. **Two follow-ups need a decision:** (a) the repo's `@vercel/sandbox` is 2.1.0 but Vercel's docs
   are on v5, which drops the deprecated `runtime` in favour of Dockerfile images — upgrade is a
   separate change; (b) the private `reports` bucket refuses `.pptx`/`.docx`, so decks and Word
   files cannot be stored until its `allowed_mime_types` is widened (BRAIN-8).

Gates at the end: full `tsc --noEmit` 0, vitest 402 files / 3,340 tests green, eslint clean, canon
rail pass. `npm run build` not run (OOM per instruction). `npm run test:smoke` not run (needs a
build) — the new route is 404 for everyone while disabled.

---

## Platform facts, read live (not from memory)

| fact | value | source · read |
|---|---|---|
| SDK installed in repo | `@vercel/sandbox` **2.1.0** (already a dependency; zero importers before BRAIN-7) | `node_modules/@vercel/sandbox/package.json` · 20 Dec |
| SDK the docs describe | **v5** — `runtime` removed, use `image`; v3+ default image is Ubuntu `vercel/sandbox/universal:latest` | docs `sdk-reference` last_updated 2026-12-17; `concepts/runtimes` last_updated 2026-12-02 · read 19–20 Dec |
| What v2.1.0 boots when no source given | legacy runtime `node24` = **Amazon Linux 2023**, `dnf`, user `vercel-sandbox`, cwd `/vercel/sandbox`, `sudo` available | `concepts/runtimes` · 20 Dec; SDK d.ts |
| Runtimes status | "Since August 7th, runtimes are deprecated" | `concepts/runtimes` · 20 Dec |
| Default network | **allow-all**. `deny-all` "blocks outbound network traffic, including DNS". Policy can be set at creation ("ensuring they will never run without them") or live via `sandbox.update({ networkPolicy })` (`updateNetworkPolicy` deprecated) | `concepts/firewall` last_updated 2026-12-02 · 20 Dec |
| Persistence | **Persistent by default** in v2+: auto-snapshot on stop (snapshot storage billed). Opt out with `persistent: false`; non-persistent discards the filesystem on stop | `concepts/persistent-sandboxes` last_updated 2026-11-23 · 20 Dec |
| Snapshots | `sandbox.snapshot({ expiration })` stops the session and returns `snapshotId`; create from it with `source: { type: 'snapshot', snapshotId }`; default expiry 30 days after last use, `0` = never; region-bound (`snapshot_region_mismatch` otherwise) | `concepts/snapshots` last_updated 2026-12-04 · 20 Dec |
| Custom images (v5 only) | OCI image pushed to Vercel Container Registry, `vercel vcr build docker . repo:tag --push`; ENTRYPOINT/CMD not run | `concepts/images` last_updated 2026-12-16 · 20 Dec |
| Auth | OIDC token automatic on Vercel deployments; locally `vercel link` + `vercel env pull` → `VERCEL_OIDC_TOKEN` (expires 12 h). Access-token alternative: `VERCEL_TEAM_ID` + `VERCEL_PROJECT_ID` + `VERCEL_TOKEN` passed explicitly | `concepts/authentication` last_updated 2026-08-25 · 20 Dec |
| Pricing (Pro, iad1) | Active CPU **$0.128/h**; memory **$0.0212/GB-h** (2 GB per vCPU, 1-min minimum increments); creations **$0.60/1M**; snapshot storage **$0.08/GB-month**; data transfer included (Pro). Usage counts against the Pro $20/month credit first | `sandbox/pricing` last_updated 2026-12-16 · read 19 Dec |
| Hobby | 5 CPU-h, 420 GB-h, 5,000 creations/month included; creation **pauses** past quota; max 4 vCPU, 45-min sessions; 10 concurrent | same |
| Pro limits | max **8 vCPU / 16 GB**, sessions up to **24 h**, 10,000 concurrent, 64 GB disk, default timeout **5 min**; vCPU allocation starts at 150/min ramping to 5,000/min; control plane 10,000 req/min | same |
| Docs' own example | 5 min · 2 vCPU · 4 GB · 10% util ≈ **$0.0092** | same |
| Pro trial | Hobby limits apply; creation returns **HTTP 402** at the limit | same |

**Decision under the standing table (code wins):** the code targets the INSTALLED 2.1.0 API, not
the v5 docs. Upgrading to v5 (to use `image` / VCR images instead of a deprecated runtime +
snapshot) is a dependency change with its own risk; it is recorded as a follow-up, not done here.

---

## PHASE 1 — Runner

**files** `src/lib/sandbox/config.ts` (new), `cost.ts` (new), `runner.ts` (new), `runner.test.ts` (new)

- `runSandboxJob(job, deps)` — creates ONE VM with `networkPolicy: 'deny-all'` **at creation**,
  `persistent: false`, `env: {}`, vCPUs clamped to 1/2/4, session timeout clamped 30 s–10 min,
  per-command `timeoutMs` bounded by the remaining job budget. Boots from
  `ARIA_SANDBOX_SNAPSHOT_ID` when set, else runtime `node24`.
- Aborts **before writing any input** if the VM reads back a policy other than deny-all (readback
  undefined = cannot check; creation-time policy still applies).
- Inputs → `/vercel/sandbox/job/in/*` mode `0o444`; outputs read from `job/out/*` as bytes, capped
  25 MB each, 40 files; a missing output is reported, never invented.
- Refuses any command env var whose name looks like a secret (KEY/TOKEN/SECRET/SUPABASE/…).
- `stop()` in `finally` — on success, non-zero exit, SDK throw, policy abort. A failed stop marks
  the run failed.
- Every run (including create failures) logged via the canonical `logAICallSafe` →
  `aria_ai_calls` with `provider='other'`, `role='document'`, `agent_key='sandbox:<kind>'`,
  `model_id='vercel-sandbox'`. Both values verified live against the CHECK constraints (20 Dec).
  `cost_usd_cents` = **ceil upper bound** (integer column; a $0.009 run cannot be stored
  exactly); the exact estimate and whether CPU was measured go in `response_summary`. A create
  failure logs cost **null (unknown)**, never 0.
- **Inert:** unless `ARIA_SANDBOX === '1'` exactly, returns `disabled` and never imports the SDK.

**RULE 11 cost:** this is not an LLM call, so `scripts/ai-cost-model.ts` (token-based) does not
model it; the per-run figure comes from `cost.ts` with the docs' rates. A ~1-minute render at
2 vCPU costs ≈ **$0.0016** (memory 1-min minimum $0.0007 + CPU upper bound $0.0043 if unmeasured
→ ≤ $0.0050). At an assumed 5 artifacts/business/day: **≤ $0.025/business/day** upper bound,
typically ~$0.01. `ai-cost-model.json` deliberately NOT edited — other sessions are editing it
in parallel (merge conflict risk) and it has no non-LLM job shape.

**sweep** `@vercel/sandbox` importers before this phase: **0**. Other sandbox runners
(`grep -rn "Sandbox.create\|vercel/sandbox" src scripts`): **0**. `aria_ai_calls` writers reused,
not duplicated (canonical `src/lib/aria/log-ai-call.ts`).

**mutation checks** (each restored after):
| mutation | red |
|---|---|
| `networkPolicy` → `'allow-all'` | 1 of 19 |
| delete the `stop()` call | 6 of 19 |
| `persistent: false` → `true` | 1 of 19 |
| disable the non-deny-all readback abort | 1 of 19 |

**gates** vitest full suite 398 files / 3,300 tests green · eslint (changed) clean · canon rail
pass · **tsc: full-project `tsc --noEmit` was OOM-killed twice (exit 137) at 6 GB on this 8 GB box
while parallel sessions held ~4 GB**; scoped `tsc -p` over every BRAIN-7 file and its imports with
the repo's own tsconfig = **0 errors**. Full tsc re-attempted at the end of the run (see summary).
`npm run build` skipped per instruction (OOM).

## PHASE 2 — Image recipe

**files** `src/lib/sandbox/image-recipe.ts` (new), `image-recipe.test.ts` (new),
`scripts/sandbox-build-image.ts` (new), `docs/aria/SANDBOX-IMAGE.md` (new — the "doc to build it"
the sprint asked for)

- Supported route for the INSTALLED SDK: bootstrap a VM → `snapshot({ expiration: 0 })` → jobs
  create from `{ type: 'snapshot', snapshotId }` (`ARIA_SANDBOX_SNAPSHOT_ID`). The docs' Dockerfile
  → VCR `image` route needs SDK v3+/v5; recorded as a follow-up.
- Bootstrap (allow-all — the only open-network VM, running only the recipe's own two scripts) installs:
  Chrome for Testing `chrome-headless-shell` (AL2023 has no Chromium package) + its libs via dnf;
  Inter / Fraunces / Noto Sans / Noto Serif TTFs from google/fonts + distro Noto/CJK/emoji best-effort;
  puppeteer-core, pptxgenjs, docx, exceljs, echarts (SSR); Typst static binary; pandas,
  matplotlib, openpyxl; a manifest with the chrome path.
- `verify.sh` must print `VERIFY_OK` (ldd "not found" check, fc-list fonts, every import, an
  ECharts SSR render, Python imports) or no snapshot is taken; the VM is stopped on any failure.
- **UNVERIFIED until a real run**: AL2023 package names and the google/fonts / typst URLs were not
  executed (no Vercel credentials in this session). The verify script is what turns a wrong name
  into a failed build rather than a silently broken snapshot.

**mutation checks**
| mutation | red |
|---|---|
| accept exit 0 without the OK marker | 1 of 24 |
| no `stop()` on a failed build | 2 of 24 |
| drop the `ldd` call from verify | **0 — FAILED TO FAIL** (test matched the looser needle `grep 'not found'`). Test pinned to the exact `ldd "$CHROME" \| grep 'not found'` pipeline; re-run → 1 of 24 red. |

**sweep** other image/bootstrap recipes: `grep -rn "chrome-headless-shell\|@sparticuz/chromium" src scripts`
→ 1 sibling, `src/lib/aria/deliverable-pdf.ts` (in-function Chromium via @sparticuz). Left
untouched: BRAIN-8 makes `generate_pdf`/`deliverables.ts` adapters onto this runtime.

**gates** sandbox vitest 24 green · scoped tsc 0 · eslint clean · canon rail pass.

## PHASE 3 — Ledger injection + copy-out

**files** `src/lib/sandbox/ledger.ts` (new), `storage.ts` (new), `storage.test.ts` (new),
`src/app/api/aria/sandbox-output/[runId]/[name]/route.ts` (new, server-only), `route.test.ts` (new)

- `buildLedger(businessId, entries)` → stable, sorted `ledger.json` of verified figures, each with
  a required `source` (the typed tool that computed it). Refuses NaN/Infinity, `undefined`
  (unknown must be `null`), bad/duplicate keys, objects, >2,000 entries, >2 MB. Written into the VM
  read-only (0444) at `job/in/ledger.json` via `ledgerInputFile()`. The VM never receives
  credentials (P1 already forces `env: {}` and refuses secret-looking command env).
- `saveSandboxOutputs()` copies output BYTES to the existing PRIVATE `reports` bucket under
  `sandbox/<businessId>/<runId>/<name>`, `upsert: false`, error-checked per file (RULE 7). Reuses
  `DELIVERABLE_PDF_BUCKET`, `DELIVERABLE_PDF_SIGNED_TTL_SECONDS` and `resolveDeliverableBusinessId`
  from `src/lib/aria/deliverable-pdf.ts` — no fourth resolver.
- Served ONLY through `/api/aria/sandbox-output/<runId>/<name>`: session → owner's business
  resolved server-side → object path built under that business's prefix → 60 s signed URL,
  `private, no-store`. Another business's run, bad ids, traversal, unsupported types → 404 (no
  probing). Inert (404) unless `ARIA_SANDBOX=1`.
- Bucket allow-list read live (20 Dec): pdf, png, jpeg, webp, html, csv, xlsx; 50 MB limit;
  `public=false`. The content-type map is pinned to it by a test. **pptx and docx are refused** —
  widening `allowed_mime_types` is a founder storage-config change (BRAIN-8).

**no DB table**: there is no artifact/run table yet (D5 is BRAIN-8 DDL), so ownership is the
storage prefix and the run record is the `aria_ai_calls` row from P1. Nothing here writes schema.

**mutation checks**
| mutation | red |
|---|---|
| `upsert: false` → `true` | 1 of 46 |
| ledger accepts NaN/Infinity | 2 of 46 |
| drop the content-type gate | 1 of 46 |
| route reads the business id from the query string | **0 — FAILED TO FAIL** (no test sent one). Added "ignores any business id the request carries"; re-run → 1 red. |
| route no longer inert when disabled | 1 of 46 |

**sweep** owner-checked signed-URL routes: `grep -rln "createSignedUrl" src/app` → the existing
`deliverable-pdf/[id]` pattern only; mirrored, not modified. `upload(` into `reports`:
`aria-tools.ts`, `deliverable-pdf.ts` (untouched).

**RULE 13**: this adds an auth-adjacent route. `npm run test:smoke` needs a production build,
which OOMs in this environment — **not run**. The route is 404 for everyone until `ARIA_SANDBOX=1`.
A smoke assertion in `tests/smoke/owner-flows.spec.ts` is outside this sprint's file domain —
listed for the coordinator.

**gates** full vitest 401 files / 3,328 tests green · scoped tsc 0 · eslint clean · canon rail pass.

## PHASE 4 — Render smoke path

**files** `src/lib/sandbox/render.ts` (new), `render.test.ts` (new), `scripts/sandbox-smoke.ts`
(new); `runner.ts` / `runner.test.ts` (+ additive `created` flag, P1 files, same sprint domain)

- `renderHtmlInSandbox({ businessId, html, ledger?, options?, store? })` → writes `page.html`,
  `render.json`, `ledger.json` (via P3) and a per-job `render.cjs` (not baked, so script changes need
  no image rebuild); runs the kit's Chrome headless shell through puppeteer-core; **aborts every
  request that is not data:/about:/file:** (defence on top of the VM's deny-all, and stops `load`
  waiting on a dead network); exposes the ledger as a frozen, non-writable `window.ledger`; waits
  for fonts; prints PDF + PNG. Result is `ok` only with `RENDER_OK`, `%PDF-` and the PNG signature.
  `store: true` saves both via P3 and returns owner-checked app paths.
- **Finding from a REAL Chrome run** (this box has `/usr/bin/google-chrome`; kit simulated at
  `/vercel/sandbox/aria-kit` with the repo's puppeteer-core): the first version used
  `page.evaluateOnNewDocument` to expose the ledger. **Chrome does not run it for `setContent`** —
  the PNG rendered the heading but not the ledger figure, and every unit test was green (the fake
  VM cannot see this). Fixed: `injectLedger()` puts the script first in `<head>`, escapes `<`;
  it is a self-contained exported function serialised into the VM script, so the unit tests run
  the same code the VM runs. Re-run: PNG and PDF both show "Revenue 7d: $1234.50"
  (`pdftotext` confirmed), the external `<img>` was blocked without hanging.
- `scripts/sandbox-smoke.ts` (coordinator, on Vercel or after `vercel env pull`): (1) render in a
  deny-all VM, files to `/tmp/aria-sandbox-smoke/`; (2) a DNS lookup **and** an HTTPS fetch from
  inside a VM must both fail (`NET_BLOCKED`); (3) both VMs stopped. ✓/✗/⊘, non-zero unless
  something passed. `--store` also exercises the private bucket.
- **Ran here without credentials:** disabled → `⊘ … nothing checked`, exit 2. Enabled →
  `✗ … Could not get credentials from OIDC context` for both VM checks, `⊘ VM stopped — no VM was
  created`, exit 1 (first version printed `✗ probe VM stopped — stopped=false` for a VM that never
  existed; the additive `created` flag fixed that misleading line). **No real Vercel Sandbox VM was
  created in this session.** The real path (Firecracker VM, deny-all enforcement, snapshot boot)
  is proven only by the coordinator running the smoke.

**mutation checks**
| mutation | red |
|---|---|
| skip the `%PDF-` check | 1 of 53 |
| skip the `RENDER_OK` check | 1 of 53 |
| page requests `continue()` instead of `abort()` | 1 of 53 |
| ledger JSON not `<`-escaped | 1 of 53 |
| ledger not frozen | 1 of 53 |

**sweep** other HTML→PDF renderers: `src/lib/aria/deliverable-pdf.ts` (@sparticuz in-function),
`grep -rln "page.pdf(" src` → reported, not migrated (BRAIN-8 makes them adapters).

**gates** full vitest 402 files / 3,340 tests green · **full `tsc --noEmit` = 0** (memory was free
on this attempt) · eslint clean · canon rail pass · `npm run build` skipped per instruction.
