# Aria sandbox kit — how to build and switch on (BRAIN-7)

The artifact engine renders inside a **sealed Vercel Sandbox**: one VM per business per job,
network `deny-all` (DNS included) from creation, no secrets, no database credentials,
non-persistent, always stopped. Packages and fonts are pre-baked into a **snapshot**, because a
`deny-all` VM cannot download anything.

Recipe source of truth: `src/lib/sandbox/image-recipe.ts` (`RECIPE_VERSION = brain7-v1`).

## What the kit contains

| part | how it gets there |
|---|---|
| Base | legacy runtime `node24` — Amazon Linux 2023, `dnf`, user `vercel-sandbox`, `/vercel/sandbox` |
| Headless Chromium | Chrome for Testing `chrome-headless-shell@stable` via `@puppeteer/browsers` (AL2023 has no Chromium package); shared libs via `dnf` |
| Fonts | Inter, Inter Italic, Fraunces, Fraunces Italic, Noto Sans, Noto Serif (TTF from google/fonts, OFL) + distro Noto/DejaVu/Liberation best-effort (CJK, emoji) |
| Node libs | `puppeteer-core@25`, `pptxgenjs@3`, `docx@9`, `exceljs@4`, `echarts@5` (SVG SSR) in `/vercel/sandbox/aria-kit/node_modules` |
| Typst | static musl binary from typst's GitHub releases → `/vercel/sandbox/aria-kit/bin/typst` |
| Python | `pandas`, `matplotlib`, `openpyxl` (`pip --user`) |
| Manifest | `/vercel/sandbox/aria-kit/manifest.json` — chrome path, typst path, recipe version, build time |

`verify.sh` must print `VERIFY_OK` before any snapshot is taken: it checks `ldd` on Chrome for
missing libraries, `fc-list` for the house fonts, every Node import, an ECharts SSR render, and the
Python imports.

## Build it (founder / coordinator, once per recipe change)

1. **Enable Sandbox on the Vercel team** (Pro plan — Hobby pauses creation at its quota; a Pro
   *trial* returns HTTP 402 at the Hobby limits).
2. Locally, in the repo: `vercel link` then `vercel env pull` (writes `VERCEL_OIDC_TOKEN`, valid
   12 h).
3. `ARIA_SANDBOX=1 npx tsx scripts/sandbox-build-image.ts --yes`
4. Copy the printed `snap_…` id into the Vercel project env as `ARIA_SANDBOX_SNAPSHOT_ID`
   (Production and Preview). Snapshots are **region-bound** — build in the region the jobs will
   run in (default `iad1`).
5. Run the smoke: `ARIA_SANDBOX=1 npx tsx scripts/sandbox-smoke.ts` — it renders a PDF and a PNG
   in a deny-all VM and proves outbound network is blocked.
6. Only then set `ARIA_SANDBOX=1` in the Vercel project env. Until then every sandbox code path
   returns `disabled` and production is unchanged.

## Cost (Pro, iad1, rates read 19 Dec 2026 from vercel.com/docs/sandbox/pricing)

- Build: 4 vCPU × ~10–20 min ≈ **$0.10–0.35** once.
- Snapshot storage: **$0.08/GB-month**, never-expiring. Expected a few GB → under $1/month.
- Each job: ~1 min at 2 vCPU ≈ **$0.0016** (≤ $0.005 upper bound when CPU is unreported).
  Counts against the Pro plan's $20/month usage credit first.

## Known follow-ups

- `@vercel/sandbox` is **2.1.0** in the repo; current docs describe **v5**, where `runtime` is gone
  and the preferred route is a Dockerfile image in Vercel Container Registry. Runtimes are
  deprecated (since 7 Aug). Upgrading the SDK and moving this recipe to a Dockerfile is a separate,
  deliberate change.
- The private `reports` bucket accepts pdf, png, jpeg, webp, html, csv, xlsx only (read live
  20 Dec 2026). **pptx and docx outputs are refused** until the bucket's `allowed_mime_types` is
  widened — a storage-config change for the founder, recorded for BRAIN-8.
