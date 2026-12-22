# RUN-CATCH-1 — "Aria catches it" (no more 1950s upload boxes)

## SUMMARY (read this first)

- **Branch** `catch-1` (worktree `/home/claude/wt/catch`), from `main` @ `b2eaf38`. NOT pushed (agent brief: never push).
- **Phase 1** — the shared component `src/components/catch/` (CatchInput · stage · tray · cards · pure core) + 23 tests + demo page `/dev/catch`.
- **Phase 2** — every `<input type="file">` in the app swapped to `<CatchInput>`: **39 found / 39 replaced across 32 files / 0 left** (sweep below).
- **Three things the founder needs to know**
  1. Nothing about any upload endpoint or its validation changed. Each site's own `onChange` still receives the files — Aria only changed how a file *arrives*: a tray instead of the grey picker, drop-anywhere, paste-anywhere, and a card with progress, plain-words errors + Retry, and one next step.
  2. The "smart next step" is code-first ($0, no model call): it reads the filename, type and a CSV's header row, then hands the file to the reader that already exists (receipt scan, the PARITY-3+13 delivery/shelf photo proposal in Ask, the inventory/customer/supplier importers, Ask's sheet analysis). Nothing is sent, spent or changed without the owner tapping it and then approving on the destination page.
  3. **Not verified in a real browser** (no browser in this sandbox). Verified in jsdom: drop, paste, keyboard/tray/Escape/focus return, reduced motion, refusal, retry. Please check on a phone: `/dev/catch`, then Ask Aria 📎, Receipt scan, Products → photo.
- **Switch on**: nothing. Drive/Gmail tiles use the PARITY-11 connectors (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET already used there); unconnected → "Connect to use".

## The design (founder rule: take inspiration, never copy)

| moment | what happens |
|---|---|
| drag a file over ANY page that takes files | the page softly dims, Aria's orb rises from the bottom with ripples: "Let go — I've got it" + where it will go |
| drop it anywhere | the file flies into the corner as a card and springs into place; one fitting input → straight in; several → Aria asks "Where should this go?" as a row of named destinations (not a dialog); none → a card says so in plain words |
| paste (⌘V) | an image/file goes the same way; a pasted table becomes a CSV for a CSV importer; pastes while typing stay typing |
| tap attach (any site's own button, any `<label>`) | instead of the grey system picker, a tray rises: live **Camera** tile (snap in place; falls back to the phone camera), **Files**, **Just caught**, **Your files & things shared from your phone** (library = where PARITY-14 shares land), **Google Drive / Gmail** (PARITY-11: connected → Aria finds it; not → connect). Swipe down / Esc / tap outside to close; 44px targets |
| a site that showed the raw "Choose file / Browse…" box | gets the catch pad (glowing orb + "Drop it anywhere, paste it, or tap") |
| upload in progress | the card's ring glows round while the site's own `uploading` flag is on; ✓ glow when done |
| upload failed | the card says it in plain words with **Retry** (re-delivers the same files) — never an alert() |
| reduced motion | no flight, no ripples — the card is simply there |

Accessibility: the real native input is still rendered (visually hidden, tabIndex -1, labelled) so refs, `required`, forms and `ref.current.files` keep working; the visible control is always a real `<button>` with an aria-label; the tray is `role=dialog` with focus moved in and returned on close; cards are `role=status aria-live=polite`.

MICRO-10 (`src/components/motion/`) is NOT on `main` (it exists only on branch `micro-10` / the main checkout's untracked files), so motion is self-contained in `catch-css.ts` (CSS keyframes, all disabled under prefers-reduced-motion).

## PHASE 1 — the shared component  (commit `21508a7`)

- files: `src/components/catch/` — `catch-core.ts` (pure: accept grammar, instant read + next step, routing, plain-words errors, `setInputFiles`), `catch-store.ts` (page registry, cards, tray, hand-off), `CatchInput.tsx` (the drop-in), `CatchStage.tsx` (veil/orb, chooser, dock, page-wide listeners), `CatchTray.tsx`, `catch-css.ts`, `index.ts`; tests `catch-core.test.ts` (11), `catch-render.test.ts` (12, jsdom via esbuild like answer-feedback-retry.test.ts); demo `src/app/dev/catch/page.tsx`.
- sibling sweep: existing helpers reused, none re-written — `lib/aria/files/client.ts` (`libraryFileAsFile` for the library strip), `/api/aria/files` (library), `/api/connectors` (PARITY-11), the `?draft=` param Ask already reads (PARITY-14), `photo-proposal.ts` DELIVERY_RE (the docket draft is worded to trigger it). `lib/motion.ts useReducedMotion` not used: reduced motion is read at the moment of the catch (`prefersReducedMotion()`), which the store needs outside React.
- mutation checks: (a) CatchInput.handleClick without `preventDefault` → "ref.click() opens the tray" RED (1); (b) CatchStage.onDrop without the `defaultPrevented` guard → "a drop the page already handled is left alone" RED (1). Both restored → 23/23 green.
- decisions: page-wide stage is hosted by the first mounted CatchInput (no root-layout edit, no provider); the tray is used on desktop too (Files tile = the real picker, on purpose); "recent photos" strip NOT faked — browsers do not expose the camera roll; "Just caught" + the library strip are the honest equivalents.

## PHASE 2 — every upload site swapped  (commit: the one after `21508a7` on `catch-1`)

SWEEP: `grep 'type="file"' src/**/*.tsx` → **39 inputs in 32 files. 39 replaced. 0 left.** (4 `type: 'file'` hits in API routes + `business-brain.ts` are server code, not UI.) The rail `catch-sweep.test.ts` now fails on any new raw `<input type="file">` outside `src/components/catch`.

| area | files (inputs) |
|---|---|
| Ask | `AskAriaTransition.tsx` (2: 📎 attach = primary, fills the composer for next steps via `onSuggest={setInput}`; 🧾 receipt reader, busy=uploading), `ask-aria/classic` (1), `pos/ask` (1), `chat/ChatWindow` (1), `chat/ScreenshotToCode` (1) |
| receipts / docs | `receipt-scan` (1), `compliance` (1, busy per item), `audit-checks` (1), `visa/documents` (1 — was a visible Browse box → catch pad) |
| imports (CSV) | `customers`, `import-data`, `inventory/import`, `integrations` (visible box → pad), `delivery`, `supplier-import`, `onboarding` (2), `pos/products`, `pos/import`, `pos/setup/migrate`, `pos/setup/migrate/shopfront`, `RecipeImportTab` |
| images / media | `pos/ProductForm`, `ProductEditPanel` (2), `MenuBuilderClient` (2), `studio` (2), `reels` (2), `social` (2), `marketplace`, `dashboard/community`, `community/create`, `community/me` |
| POS terminal-adjacent | `pos/SplitModal` (split-bill receipt OCR) — additive, nothing awaited on render, tray reads the library only when opened. Sale path untouched. |

Each swap is: `<input type="file" …>` → `<CatchInput label="…" [busy={siteFlag}] …>` + one import line. ref, accept, multiple, capture, required, id/htmlFor, onChange — all passed through unchanged.

- mutation check: restore one original page (`dashboard/customers`) → both sweep tests RED (2); restored → green.
- gates: tsc — **the full-program `tsc --noEmit` cannot complete in this sandbox**: it needs ~5.3 GB and the shared bash cgroup is capped at 6 GB, so the kernel OOM-killed it (exit 137) on every attempt, including with the machine otherwise idle. Ran instead: a program rooted at all 44 changed/new files (`tsconfig.catch.json`, extends tsconfig.json, follows every transitive import) → **exit 0, 0 errors** (it found and I fixed 2 real errors first). **Vercel's build is the first full-program check — watch it.** vitest full suite: 5506 passed, 2 failed → 1 was mine (demo page used a bare Fraunces fontFamily — fixed), 1 is pre-existing on main (`route-query-rule.test.ts`: 3 `src/app/api/aria/...` routes, untouched here). eslint on all changed files: 0 errors; 44 warnings = identical count on the same files before this sprint. canon-rail-guard --base=main: pass.

## NOT done, and why

- `supplier-import` still uses `alert('No valid rows found…')` for a parse failure: that message is reached from the page's own drop zone too (which bypasses CatchInput), so moving it onto the card would lose it on that path. Left as is (RULE 0); a later UI sprint can give the page an inline error.
- Drive/Gmail are not browsed inside the tray — no list-files route exists; the tile hands the request to Ask's connector tools (`gdrive_search` / `gmail_get_attachment`) via `?draft=`, which is the owner-approved path that already works.
- No new model call. The instant read is filename/type/CSV-header heuristics; a deeper read happens only when the owner taps the next step (existing readers).
- Not exercised in a real browser (none here). Founder check list: `/dev/catch` on a phone (tray, camera tile, swipe down), drag a PDF onto Receipt scan, paste a screenshot into Ask, Products → photo.
- `eval:ask` not extended: this sprint changes no Ask answer behaviour.
