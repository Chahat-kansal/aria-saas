# RUN — PARITY-7+8 · design, motion, whiteboard, live numbers, mini-apps

Branch `parity-7-8-design` from `main` 1ae9b49 · worktree `/home/claude/wt/design` · autonomous (RULE 20) · NOT pushed (brief: never push).

## One-screen summary

| phase | parity rows | state |
|---|---|---|
| P1 brand kit, signage, social + print sizes, menus | C6, D6 | **done** |
| P2 motion: 15-second reel → MP4 + GIF | C9, D9 | **done** (video made on the owner's tap; posting never automatic) |
| P3 plan board / whiteboard | C7 | **done** (no new table) |
| P4 live-number dashboards | C8 | **done** (no model call) |
| P5 AI mini-apps with saved data | C13, C14 | **done** (no new table; scale-path DDL written, not needed) |

Commits: `04b4fcd` (P1+P2) and the P3+P4+P5 commit after it — two, not five, because the phases share files and every commit had to be a type-checked tree (why below). Gates on the final tree: tsc 0 · vitest 588 files / 5,258 tests green · eslint 0 · eval:ask 370/390 (floor 362) · canon rail pass.

**The three things the founder needs to know**

1. **Nothing to switch on for most of it.** Brand kit, sizes, boards, live numbers and mini-apps work as soon as this merges. The reel video needs `ffmpeg-static`'s binary in the Vercel function (traced in `next.config.mjs` for `/api/aria/artifacts/[id]/video`) — **not verified on a Vercel deploy from here**; if the first "Make the video" says the encoder is missing, that include is the place to look. `NEXT_PUBLIC_APP_URL` must be the https site URL for Sip's logo to show (Sip's `logo_url` is the app-relative `/cx/sip-…`, read live).
2. **Sip's brand colour (#1d9bf0, Menu Builder) is too light for printed pages (2.87:1 on the page, needs 3:1)**, so artifacts use the house accent and the status note says so. Pick a darker accent in Menu Builder to see it on signs and reels.
3. **Posting stays with you.** Reels and social sizes are files you download and post yourself. Handing a reel to the social scheduler was **PARKED**: the scheduler needs a public media URL and artifacts live in a private bucket; making one public is a data-exposure decision for you.

---

## Decisions taken under the standing table

- **Reuse, not new schema.** Boards, live dashboards and mini-apps are artifacts: `aria_task_outputs` head (kind_detail `board` / `live_numbers` / `tool_app`) + `aria_artifact_versions` (source = readable markdown + the exact JSON, `source_kind 'markdown'`). The owner's board edits and a mini-app's saved entries live on the head's `data_snapshot`, written with compare-and-swap on a rev counter. Proven against the live DB in a rolled-back `DO` block: first save matches `kv_rev IS NULL` (1 row), a stale writer matches 0 rows, the current rev matches 1, board `rev` CAS 1 row; the version insert with a partial status and no note is refused by `aria_artifact_versions_note` (sqlstate 23514) — `honestNote()` already prevents that.
- **Brand kit read from where the owner already sets it** (`businesses.name/logo_url` + the default Menu Builder `menu_configs.brand_kit` {accent, font, logoEmoji}); Menu Builder's `FONTS` list is the font source, so the two cannot drift. No new settings page.
- **Remotion not reused for reels.** The Studio path (`/api/reels/render` → `@remotion/vercel` sandbox, `reel_studio_sessions`) renders Higgsfield/Veo footage sessions, not a figures template. The reel is the existing artifact template + pure-CSS motion on one custom property (`--t`), frames captured by the existing in-process Chromium with page JavaScript **off**, encoded with the `ffmpeg-static` already in package.json. Generated-footage asks ("reel with my influencer", "AI video") still go to Studio (`REEL_STUDIO_RE`).
- **"calculator" / "tracker" asks moved from the read-only `mini_app` table page to the new tool app** (they now compute and save) — an upgrade; "mini app" / "interactive page|table" keep the old page.
- **"plan the Christmas week" is not claimed in Ask** without a board word ("plan board", "whiteboard", "kanban", "sticky notes"): a bare "plan …" stays with the action planner. On /dashboard/aria/make the owner types it straight into the board box.
- **Live numbers: tiles picked by code, not a model** (zero AI cost); every tile is a named data-ledger figure (BRAIN-8 ledger ← `getBusinessSnapshot` / `fetchDashboardData` → canonical `getRevenueForRange`); every open re-reads and records the figures in `aria_evidence_ledger`.
- **Mini-apps: the model writes a declarative spec, never code.** One formula parser (`mini-app/expr.ts`, ES5 source) runs on the server (every formula checked against declared keys before saving) and in the page. The page is the fixed runtime in an opaque-origin iframe under BRAIN-8's no-network CSP; its only channel is `postMessage` to the hosting Aria page (`ToolAppFrame`), which forwards `list`/`put` to `/api/aria/mini-apps/<id>/kv` (owner's business + that app id). Saved entries are **append-only** (no delete op: a temperature/waste log is a record). Reruns ("Change this") use the cheap tier.

## PARKED

- **Reel → social scheduler hand-off** (approval-gated `social_posts` draft). Needs a public media URL; artifacts are private. Founder decision.
- **Sticky note → proposed task** (C7 row's stretch). `aria_user_tasks` rows are jobs Aria *executes*; `createDecision` would create a decision with no executor (failure pattern #1). Needs a defined task target.
- **Brand kit in the sealed-sandbox path** (`ARIA_SANDBOX=1`, model-written HTML) and in DOCX/PPTX exports: not applied there (templates only).
- **Dedicated table for mini-app records** — written as `docs/aria/ddl-pack/14_parity8_mini_app_records.sql`, NOT needed now (caps: 1,000 entries / 600 KB per app, with a plain "download CSV" message).

## NOT verified

- React surfaces (`/dashboard/aria/make`, `BoardEditor`, `LiveNumbersView`, `ToolAppFrame` in `ArtifactCard`) were **not opened in a signed-in browser** — no dev server/session here. Their logic paths are covered by unit tests and the runtime/bridge by a real Chromium run (below).
- Vercel deploy of the ffmpeg/chromium tracing includes (`next.config.mjs`).
- `npm run build` not run (brief: sandbox too small; Vercel builds it).

## Proof (rendered output, not just compilation)

- P1: branded A-frame (A1) and Instagram-story posters rendered by the real in-process Chromium from one spec + the brand kit: Playfair display font, brand accent, emoji mark, prices A$5.00/A$4.50 from `price_list`.
- P2: a "This week at Sip" reel → **180 frames, MP4 153 KB + GIF 845 KB in 37 s** locally; frames at 1.2/4.5/8/13 s show title → KPI scene (A$4,446.90, 212) → menu scene → brand end card; no checks flagged.
- P5: the tip-split app in real Chromium (web security ON) inside a host page doing exactly what ToolAppFrame does: shares A$100.00 / A$200.00 for 5 h / 10 h of A$300; `fetch` blocked by CSP; `document.cookie` → SecurityError; `window.parent.document` → SecurityError; "Save split" reached the host store and the log/summary updated. *Finding:* `@sparticuz/chromium`'s default args include `--disable-web-security`; with them the frame CAN read the parent — irrelevant to owners' browsers and to our server renders (page JS is off there), but anyone testing isolation with those args gets a false result.
- P3: the board page rendered (three columns, coloured notes, one link).

---

## PHASE 1+2 — brand kit, sizes, signage · reel MP4/GIF

(one commit: the two phases share `render/html.ts`, `types.ts` and `kinds.ts`; splitting them would have produced an intermediate tree that was never type-checked)

- files: `src/lib/artifacts/design/{brand-kit,sizes,render-size}.ts` (new), `motion/reel-video.ts` (new), routes `artifacts/[id]/sizes`, `artifacts/[id]/video` (new); `render/html.ts`, `types.ts`, `spec.ts`, `kinds.ts`, `writer.ts`, `engine.ts`, `eval-runner.ts`, `ArtifactCard.tsx`, `artifacts/[id]/route.ts` (+`layout` field, additive), `next.config.mjs` (tracing), `ask.eval.ts` (+1 import line), `tasks-parity78.ts` (new), `artifacts.test.ts` (+1 fake dep line).
- sibling sweep: `Record<ArtifactLayout|ArtifactFormat` consumers → 0 outside the engine; `ARTIFACT_FORMATS` users → `store.isArtifactFormat` (mp4/gif now download through the same signed route); layout switch statements in `render/html.ts` → 3, all extended; `renderInProcess` callers → 2 (engine + size route).
- mutation: brand kit not applied → 1 red (`every rendered page carries the logo…`); reel clock CSS removed → 1 red.
- gates: tsc 0 · vitest 587 files green · eslint 0 · eval:ask 365/385 (artifact 10/10) · canon rail pass · commit `04b4fcd`.

## PHASE 3+4+5 — plan board · live numbers · mini-apps

(one commit: the three share `dedicated.ts` and the engine dispatch)

- files: `src/lib/artifacts/{dedicated,dedicated-routes}.ts`, `board/board.ts`, `live/live.ts`, `mini-app/{expr,spec,runtime,kv}.ts`, routes `api/aria/{boards,live,mini-apps}`, pages `/dashboard/aria/{make,boards/[id],live/[id],mini-apps/[id]}`, components `BoardEditor`, `LiveNumbersView`, `ToolAppFrame`; `engine.ts` (dispatch + edit/refresh/revert), `kinds.ts` (board/live/tool nouns), `ArtifactCard.tsx`, `aria/types.ts` + `router.ts` + `agents.ts` (2 gateway-only agent keys, same pattern as `artifact_writer`), `product-map.ts` (+1 entry), `scripts/ai-cost-model.json` (+1 job: **+$0.011/business/day mid, est.**), `tasks-parity78.ts` (+5 tasks), `ddl-pack/14` (proposed only).
- sibling sweep: route-body rule (WALL 11) flagged 7 new routes reading raw JSON → all moved to `validateBody`/`validateOptionalBody`; sealed-frame sweep flagged a comment naming both sandbox tokens → reworded; `Record<AgentKey` maps → 2, both extended.
- mutation: board scrub off → 2 red; live unknown shown as A$0.00 → 2 red; kv duplicate-key guard off → 1 red; formula check off → 2 red.
- eval: `npm run eval:ask` **370/390** (floor 362; was 365/385 after P1+P2); artifact lane **15/15** after one task's own regex was made case-insensitive (`/dietary/i` — the note says "Dietary…"; the code was right).
