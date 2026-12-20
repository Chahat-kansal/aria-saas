# RUN-BRAIN-8 — the artifact maker

Branch `brain-8-artifacts` (worktree `/home/claude/wt/brain8`), from local `main` @ `8fe486c`.
Autonomous run, 20–21 Dec 2026. **Not pushed** (the coordinator merges). **No DDL.** No secrets added.

## SUMMARY — for someone who has been away all day

*(written at the end of the run — see the bottom of this file until then)*

---

## Preflight — live facts, read 20 Dec 2026 (not from the sprint document)

| fact | value | how read |
|---|---|---|
| `aria_task_outputs` | LIVE with `status_note`, `kind_detail`, `current_version_id`; kinds CHECK = 4 legacy + `document,pdf,slides,spreadsheet,chart,mini_app,image,menu,other`; statuses `ready,generating,failed,partial,unable,needs_input`; `aria_task_outputs_honest_status_note` (NOT VALID) — 51 rows | `information_schema` + `pg_constraint` via Supabase MCP |
| `aria_artifact_versions` | LIVE, 0 rows. CHECKs: note required for partial/unable/needs_input; has_source; render_pair; **paths_tenant** (first path segment = business_id); bucket = `aria-artifacts` only; UNIQUE (artifact_id, version_no); RLS owner SELECT only (writes are service-role) | same |
| `aria_evidence_ledger` | LIVE; UNIQUE (business_id, turn_id, source_id); source_id `^[A-Za-z0-9_.:-]{1,64}$` | same |
| bucket `aria-artifacts` | public = **false**, 100 MB, **any mime** (so .docx/.pptx are storable — the `reports` bucket still refuses them, BRAIN-7 follow-up (b) is answered by using this bucket) | `storage.buckets` |
| `pos_products` | `name, price, category, allergens[] , is_active, deleted_at` (allergens = the structured owner field) | `information_schema` |
| Sandbox runtime (BRAIN-7) | on `main`: `src/lib/sandbox/**`, inert unless `ARIA_SANDBOX=1` | code |
| Doc libraries | `docx`, `pptxgenjs`, `exceljs`, `echarts` were **not installed** (only `xlsx`, `puppeteer-core`, `@sparticuz/chromium`) | `require()` probe |
| An existing menu PDF builder | `src/lib/menu/menu-pdf.ts` + `/api/pos/menu-pdf` (Menu Builder, MENU-1) | grep — see "discovered" |
| No `.env.local` in this session | no Anthropic / Supabase keys → **no live model call and no live end-to-end run was possible here** | `ls` |

**Contradictions with the sprint document (code wins):** none blocking. The sprint says "render in the
sealed sandbox … DOCX via docx; PPTX via pptxgenjs; XLSX via exceljs". The four libraries were not
installed; they were added to `package.json`/lockfile (`npm install --package-lock-only`) and copied into
the shared `node_modules` from a temp prefix **without overwriting anything** (56 new package dirs, 0
replaced) — other agents' trees are unaffected.

---

## PHASE 1 — the pipeline

**Scope.** `src/lib/artifacts/**` (new): types · spec (closed re-read of the model's JSON) · guards
(typed money/% → "unknown"; dietary claims removed; rendered-text check: raw tokens + every money/%
on the page must be in the ledger) · data-ledger (snapshot + dashboard reader + `pos_products.price` +
the conversation's evidence rows, each recorded in a `TurnLedger` and stored in `aria_evidence_ledger`
→ `evidence_turn_id`) · writer (spec writer Sonnet 4.6 via `callModel`; vision critic cheap tier;
free-form designer only for the sandbox) · engine (plan → ledger → source → render → check → look-and-fix
×3 → files → save → honest status) · store (head/version rows, private bucket paths
`<business_id>/<artifact_id>/v<n>/…`, 60-s signed URLs) · sandbox-path (model HTML bound to the ledger
by code, rendered by BRAIN-7 in the sealed VM) · design system + templates (needed by the renderer, so
they land here; P2 is the legacy restyle + accessibility proof) · DOCX/PPTX/XLSX/CSV exporters.
Routes: `POST /api/aria/artifacts` (202 + waitUntil), `GET /api/aria/artifacts/[id]`,
`GET …/[id]/download?format=&v=` (owner → 60-s signed URL), `POST …/[id]/edit` (instruction | refresh | revert).
`deliverable-pdf.ts`: the in-process Chromium launch moved into ONE exported `renderHtmlInProcess()`;
`renderPdf` now calls it with exactly its old options. `fetchDashboardData` exported unchanged.
Agent keys `artifact_writer` / `artifact_critic` added (+ the two `Record<AgentKey>` maps).

**Not scope.** Ask wiring and the card (P3). Legacy deliverable restyle (P2). Model-written pptxgenjs /
python code in the sandbox (see "NOT done"). No DDL.

**Sandbox OFF (today):** fixed templates driven by the model's JSON; Chromium in-process with page
JavaScript **disabled** (`setJavaScriptEnabled(false)`; `page.evaluate` still works over CDP — checked);
no model-written code is executed anywhere. **Sandbox ON:** the designer model writes free-form HTML;
`bindModelHtml()` strips scripts/handlers/external URLs, fills `data-fig`/`data-table`/`data-chart`
markers from the ledger server-side, scrubs typed figures; BRAIN-7 renders it in the deny-all VM. A
sandbox failure falls back to the templates and says so in the status note.

**Verify.** `src/lib/artifacts/artifacts.test.ts` — 31 tests: DDL literal pin; ledger-only numbers
(scrub, rendered report, menu prices); unknown stays unknown (render, ledger, failed source named);
allergen rule; closed spec; honest statuses (incl. the store mirroring the DB note CHECK); tenant paths;
routing; sealed binding; preview CSP; real OOXML zips (docx/pptx text, xlsx live `SUM` formula); engine
end-to-end with fakes (ready save, look-and-fix ×3, no-PDF partial, writer failure, edit → v2, failed
edit leaves head, sandbox on/off and fallback).
**Live DB proof (rolled back):** a `DO` block inserted the exact head/version shapes the engine writes
for Sip and then raised: `head generating/menu ok; v1 partial+note ok; head->v1 ok; partial w/o note ->
23514; foreign path prefix -> 23514; duplicate version_no -> 23505; ready w/o source -> 23514; failed
edit version w/o source ok` — nothing persisted.
**Rendered output (local, real Chromium, fixture ledger):** report / menu / deck / dashboard / letter /
poster / mini-app → PDF + PNG in 1.5–4.6 s each; DOCX/PPTX/XLSX opened as zips. Screenshots in
`/home/claude/shots/brain8/` (not committed). The rendered-text check found one real defect on the first
run — the chart's axis name "A$" next to tick "0" read as "A$ 0" — fixed (axis unit is "AUD").

**Mutation checks.** (1) `cleanModelText` with the typed-figure scrub removed → **2 tests red**
(rendered report; OOXML). (2) the failed-edit head guard removed → **1 red** (head moved to the failed
version). Both restored → 31/31.

**Sweep.** In-process Chromium launchers outside this domain: **10** (`invoices/[id]/pdf`, `invoices/send`,
`wholesale/.../generate-invoice`, `pos/timesheets/export`, `menu/menu-pdf.ts`, `inventory/report-pdf.ts`,
`canopy-reports.ts`, `reports/send-scheduled-reports.ts`, `reports/weekly-pdf.ts`, sandbox/render — the
last is the sealed one). Listed, not migrated (out of domain). Full-suite rails that caught P1/P3 code
and were satisfied rather than bypassed: WALL 11 (route bodies → `validateBody`/`validateOptionalBody`),
sealed-frame sweep (a comment wording), font-stack rail (PowerPoint takes one face name), lane-day-counts.

**Cost (RULE 11).** `scripts/ai-cost-model.json` `brain8_artifact_maker`: writer ~$0.044, critic
~$0.003, fix round ~$0.050 → **~$0.047–0.152 per artifact** (mid $0.099). Projection **AI $1.2218 →
$1.3208/business/day (+$0.0990)** mid. Sealed path (not in projection, inert): + designer ~$0.14/round +
**~$0.0016 per sandbox render**.

**Gates.** `tsc --noEmit` 0 · vitest **541 files / 4,739 tests green** (full suite, P1 tree alone, P3
set aside) · eslint (changed files) clean · canon rail pass · `npm run build` not run (instruction).
**Commit** `95e3da3`.

**NOT done, and why.**
- **Model-written pptxgenjs / python code in the sandbox.** With the sandbox on, the model writes free-form
  HTML (→ PDF/PNG). PowerPoint, Word and Excel are still produced from the spec by fixed in-process
  templates (pptxgenjs/docx/exceljs). Running model-written deck/spreadsheet code needs a second sandbox
  job script and a text extractor for the deterministic check; left for BRAIN-9/11 rather than shipping
  it unverified (no sandbox credentials here).
- **No live run.** No `.env.local` in this session: no Anthropic or Supabase service key, so the writer
  and critic were never called for real and nothing was written to production except the rolled-back proof.
- `typst` / `react` source kinds: not used (the DDL allows them; nothing writes them).

**Discovered.**
- `src/lib/menu/menu-pdf.ts` (Menu Builder, MENU-1) already prints menus with saved brand kits and
  per-item overrides. The Ask "make me a menu" artifact reads `pos_products` directly. BRAIN-10 (brand
  tokens) should make the artifact menu read the Menu Builder's saved config instead of a second look.
- `fetchDashboardData`'s `pos_sale_items` read has no sale-status filter (items from voided/draft sales
  count toward "top products"). Pre-existing, not changed (out of scope); the artifact ledger inherits it
  for `top_products_7d` — flagged for a money/grounding sprint.

---

## PHASE 2 — design quality

**Scope.** The design system itself shipped with P1 (the renderer needs it): `design/tokens.ts` (7
palettes, WCAG contrast, accent refusal), `design/format.ts` (A$1,234.50, dd/mm/yyyy, "unknown"),
`design/charts.ts` (ECharts SSR → SVG, no DOM/network; null = gap), and 9 layouts in `render/html.ts`
(report, one_pager, letter/SOP, deck 16:9, menu, poster A3, invoice-style, dashboard landscape, mini_app)
with `@page` sizes and "Page X of Y" running footers. **This phase:** the **legacy deliverable views**
(dashboard, scorecard, comparison, ranked list, single answer — `deliverables.ts`) re-skinned into the
same system, plus screen padding for the letter/dashboard previews, plus the accessibility proof.

**How (RULE 0).** All five generators begin their `<style>` with `SHARED_CSS`, so the new look is ONE
override layer (`LEGACY_THEME_CSS`, with `LEGACY_FONT_IMPORT` leading the sheet because `@import` is
ignored anywhere else). Inline dark colours are re-coloured by attribute selector + `!important`. No
generator, figure, script (sort, filter, tooltip, CSV), or data path changed.

**Before → after** (`/home/claude/shots/brain8/legacy-*-before.png` / `-after.png`, real Chromium):
near-black page, grey-on-black 10 px labels, Cormorant falling back to Times, pale sage bars →
warm paper, forest Fraunces italic titles and totals, AA-legible labels, forest bars, zebra tables,
amber low-stock accent kept. Number formatting (`$4446.90`, no separators) deliberately NOT changed:
those strings are what the grounding verifiers already match.

**Verify.** `design/design.test.ts` (13): every palette — ink/paper, ink/surface, muted/paper ≥ 4.5,
primary/paper ≥ 3 (large), onPrimary/primary ≥ 4.5, warn ("unknown")/paper ≥ 4.5; accent refusal; AU
formats; chart gap-not-zero and no "A$" in the SVG; the legacy layer's every text colour ≥ 4.5 on its
surface and present in the CSS; the font import leads. Existing `deliverables-*.test.ts` unchanged and green.
**Mutation.** Legacy muted `#4A5A50` → `#B0B0B0` in the layer → **1 red**; `aria` palette muted →
`#9AA79E` → **1 red**. Restored → green.
**Sweep.** `SHARED_CSS` users: 5 generators, all covered by the one layer. Other dark-themed HTML
outputs outside this domain (`canopy-reports.ts`, `reports/weekly-pdf.ts`, `inventory/report-pdf.ts`,
`menu/menu-pdf.ts`): **4**, listed, not touched.
**Cost.** No model call added or changed: **+$0.0000/business/day**.

**Gates.** `tsc` 0 · vitest **542 files / 4,752 green** · eslint clean · canon rail pass (scratch
render scripts moved out of the tree first — they copy `deliverables.ts`, and the rail rightly flagged
the copy). **Commit** `939b235`.

---

## PHASE 3 — in Ask

**Scope.**
- **Routing.** `decide()` offers the `deliverable` lane with reason `ARTIFACT_REQUEST=<kind>` straight
  after a pending confirmation when `detectArtifactRequest()` matches (imperative lead + a document noun:
  menu, deck/slides/PowerPoint, letter/SOP/procedure/handbook/policy, one-pager, Word doc, PDF/report/
  pack, printable poster, mini-app/interactive tool). NOT claimed, so their paths are unchanged:
  spreadsheet/Excel/CSV exports (main lane's export tool), a plain "poster"/"flyer" (image fast-path),
  dashboards/rankings/comparisons (legacy views), how-to questions. Same lane identity → anchor plan,
  registry and turn record unchanged; the legacy push is skipped when the artifact one fired (no
  duplicate candidate).
- **The lane.** An ADDED branch at the top of `strategies/deliverable.ts` (the moved body below is
  byte-identical): creates the artifact (`generating`), runs the pipeline in `waitUntil` (inside the Ask
  function's 300 s), replies at once — "Making your … now. It will appear here when it is ready" +
  `[DELIVERABLE:<id>]` (day-count rail applied before save, same as the legacy body) — and returns
  `deliverable: {…, artifact: true}`. Any start error → the legacy body runs exactly as before.
- **The card** (`components/aria/ArtifactCard.tsx`, default surface + classic): polls while generating
  (3 s → 8 s, stops at ~6 min and says "didn't finish"); status chip + plain note; live preview —
  documents in `sandbox=""` (no scripts), mini-apps in `sandbox="allow-scripts"` with an opaque origin
  and a no-network CSP (`preview.ts`); downloads in every format that version actually has (listed from
  storage); version history; **Change this** (edit_instruction → new version); **Refresh figures** (same
  design, today's ledger, no writer call); **Restore this version** (a NEW version — history is never
  rewritten). A failed change says so and leaves the previous version current.
- **RULE 0 — the existing toolbar keeps working**: `DeliverableToolbar` renders under the card with every
  action (PDF, Email, Save to Files, Schedule); only its duplicate preview is hidden (`hidePreview`, default
  false). A reopened thread recognises an artifact row by its `output_kind` (`turn-outputs.ts`).
- **Schedules.** Scheduling an artifact stores `artifact_id` in `deliverable_spec` (`readDeliverableSpec`
  keeps a uuid only); the 6 pm sender REFRESHES that artifact and attaches its new PDF
  (`artifacts/schedule.ts`); without an id, or if the refresh yields no PDF, the legacy path runs unchanged.

**Verify.** `artifacts/ask-wiring.test.ts` (8), running the real `understand()`/`decide()` and the real
lane with the engine, persistence and classifiers mocked: menu ask → deliverable first with
`ARTIFACT_REQUEST=menu`, `main` still last; a confirmation still first; dashboard ask keeps its legacy
reason; how-to not claimed; never offered twice; the lane starts + defers generation and answers with the
sentinel and `artifact: true`; a start failure falls through (and declines); artifact rows recognised on
reload; schedule spec keeps only a uuid `artifact_id`.
**Mutation.** (1) remove the artifact candidate → **2 red**. (2) remove the `!artifactAsk` de-dup guard →
**0 red the first time — a mutation check that failed to fail.** The only test that could see it used a
`general` intent, under which the legacy push never fires anyway. Added "never offered twice, even when
the legacy classifier also fires" (artifact_request intent + "Create a PDF report") → re-run: **1 red**.
Restored → 8/8.
**Sweep.** `DeliverableToolbar` users: 2 (classic, default surface) — both carry the card. Other
`deliverable_spec` writers: 1 (the toolbar). `[DELIVERABLE:` consumers: `turn-outputs.ts` (shared by both
surfaces) — unchanged regex.
**NOT verified:** the card was **not exercised in a browser** (no cloud browser per instruction, no dev
server with keys here). Type-checked, linted, and its pure isolation helper is tested. **Founder check:**
ask "make me a summer menu" in Ask; the card should show "Making it…", then a preview and download buttons.
**Cost.** No new model call (the lane only starts the P1 pipeline): **+$0.0000/business/day** beyond P1.
