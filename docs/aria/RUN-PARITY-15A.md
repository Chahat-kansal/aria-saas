# RUN-PARITY-15A — ⌘K into threads, shortcut sheet, accessibility, usage & spend

Branch `parity-15a` (worktree `/home/claude/wt/parity-15a`), from `origin/main` @ `ea766c4`.
Autonomous run (RULE 20). **Not pushed** — the coordinator merges and pushes (RULE 21 one-push).
`npm run build` was **not run** in this worktree (OOMs in this sandbox) — every phase is gated on
`tsc --noEmit` (6 GB heap) = 0, `vitest run` green, `eslint` on changed files = 0, and
`canon-rail-guard --working-tree` = pass. **The build gate is owed by whoever pushes.**

## SUMMARY

_(filled in at the end of the run)_

---

## PREFLIGHT

| thing | live state (read, not assumed) |
|---|---|
| command palette | ONE on the dashboard: `src/components/aria/AriaCommandBar.tsx`, mounted by `DashboardShell`. ⌘K toggles. Nav list + Haiku `/api/aria/command`. No thread search. Not openable on a phone (keyboard only). |
| thread search | **already built**: `/api/aria/ask/search` (GIN full-text over title + every message, business-scoped via `withBusinessContext`), `/api/aria/ask/history` (50 most recent, titles). Thread URL `?c=<uuid>` restored once on mount by `AskAriaTransition` (`readThreadId`, M11). Reused, nothing rebuilt. |
| shortcut sheet | none. Existing shortcuts found: ⌘K (palette), `[` (sidebar collapse, `Sidebar.tsx`), Enter / Shift+Enter (Ask composer), ⌘/Ctrl+Enter (approve a proposal, `ProposalCard.tsx`), Esc (close mobile nav / palette). |
| usage page | `/dashboard/settings/ai-usage` exists, reads `/api/dashboard/ai-usage`. **Nothing links to it** (grep: 0 hrefs). `/api/aria/usage` and `/api/aria/spend` have 0 consumers (confirmed). |
| `aria_ai_calls` (live `information_schema`, 20 Dec) | `agent_key text NOT NULL`, `role text NOT NULL`, `model_id`, `provider`, `input_tokens`, `output_tokens`, `cost_usd_cents integer NULL`, `success`, `created_at` … **No tag column.** |
| Sip, last 30 days (live) | 629 calls · 1 NULL cost · **523 recorded as 0¢** · Σ 119 US¢ · 13 agent keys. `daily_briefing_batch`: 234 calls, 93k tokens, **0¢** — the column is INTEGER cents, so a sub-cent call is stored as 0. |

---
## PHASE 1 — ⌘K jumps straight into a past Ask thread

- **files**: `src/lib/aria/palette-threads.ts` (new, pure helpers), `src/lib/aria/palette-threads.test.ts` (new, 12 tests),
  `src/components/aria/AriaCommandBar.tsx` (extended — same palette, no second one), `src/components/dashboard/DashboardShell.tsx` (mobile search button).
- **what changed**: typing ≥2 chars lists matching past threads — title substring (instant, from `/api/aria/ask/history`) merged
  with full-text hits across every message (`/api/aria/ask/search`), title hits first, one row per thread. Enter/tap opens
  `/dashboard/ask-aria?c=<id>` (built by M11's `threadSearch`, so it is the exact link the surface restores from). From the Ask
  page itself it does a full load, because the restore runs once on mount. A new last row, "Ask Aria: “…”", starts a new thread
  through the main Ask brain (`?q=`), and the quick answer's "Continue in Ask Aria →" now carries the question instead of opening a
  blank composer. Phones get a search button in the mobile top bar (window event `aria:open-command`). A failed thread read says so;
  it never shows as "no matches".
- **sweep**: other ⌘K handlers — 4 files; 3 are POS (`POSSidebar`, `CustomerLookupBar`, terminal) and out of domain; 1 dashboard palette (this one). Callers of `/api/aria/ask/history`: 4 (ThreadsPanel, palette, classic, pos/ask) — none changed.
- **mutation**: (1) `needsFullLoad` → always false: 1 test red. (2) removed `...threadRows,` from the rendered list: 1 test red. Both restored.
- **gates**: tsc 0 · vitest 382 files / 3166 tests green · eslint 0 · canon rail pass · build NOT run (OOM) · hook not run (no push).
- **decision (standing table, two implementations)**: thread matching uses both existing routes rather than adding prefix search to the
  SQL route — the route is shared with ThreadsPanel and tested by `search-match.test.ts`; widening it is a separate change.
- **cost**: no new LLM call. "Ask Aria: …" and "Continue" send one ordinary Ask turn only when the owner taps them (existing `?q=` path).
- **NOT done**: the POS palettes (out of domain). Not exercised in a browser — no session in this sandbox; owner should check ⌘K → type
  a word from an old thread → Enter opens it, and the 🔍 button on a phone.

## PHASE 2 — keyboard shortcut sheet (`?`), and every key it lists works

- **files**: `src/lib/ui/shortcuts.ts` (new — ONE registry + pure `matchShortcut`), `src/lib/ui/shortcuts.test.ts` (new, 10 tests),
  `src/components/dashboard/KeyboardShortcuts.tsx` (new — handler + sheet), `DashboardShell.tsx` (mounts it),
  `AskAriaTransition.tsx` (**attributes only**: `data-shortcut="composer"` ×2, `data-shortcut="new-chat"`, `aria-label` on both message boxes).
- **keys handled here**: `?` sheet · ⌘/Ctrl+/ new chat (clicks the surface's own New chat button when on Ask, else opens Ask) ·
  `/` jump to the message box (Ask only; elsewhere `/` is left to the browser) · `g d` / `g a` / `g u` dashboard / Ask / AI usage.
  **Keys listed but owned elsewhere** (pre-existing): ⌘K, `[`, Esc, Enter, Shift+Enter, ⌘/Ctrl+Enter (approve proposal).
  Single keys never fire while typing. Phones: type "shortcuts" (or "?") in the palette → "Keyboard shortcuts" row.
- **the anti-decoration test**: every sheet entry is either matched by `matchShortcut` AND has a `case` in the component, or names an
  owner file that the test reads for the exact key check — so a removed handler turns the suite red instead of leaving a lying sheet.
- **sweep**: other global keydown listeners in dashboard/aria/ask: 4 (DashboardShell Esc, Sidebar `[`, AriaCommandBar ⌘K/Esc, ProposalCard ⌘↵) — no collisions with `?`, `/`, `g`, ⌘/. `BlockRenderer.tsx:346` listener checked: unrelated. Studio's ⌘Z is page-scoped.
- **mutation**: (1) deleted the `go-usage` case → 1 red. (2) `?` → `¿` in the matcher → 1 red. (3) Sidebar `[` → `]` → 1 red (owner proof). All restored.
- **gates**: tsc 0 · vitest 383 / 3176 green · eslint 0 · canon rail pass · build NOT run · hook not run.
- **noticed**: `canon-rail-guard --working-tree` leaves files staged (it staged the worktree's `node_modules` symlink). Unstaged before each commit; nothing extra committed.
- **NOT done**: no shortcut editing/customising (no store for it without DDL). Not exercised in a browser.

## PHASE 3 — accessibility: live regions, focus management, focus rings, reduced motion

- **files**: `src/lib/ui/motion-pref.ts` (new), `src/lib/ui/a11y-parity.test.ts` (new, 11 tests), `DashboardShell.tsx`, `ThreadsPanel.tsx`,
  `AriaAvatarMount.tsx`, `KeyboardShortcuts.tsx` (switch), `AskAriaTransition.tsx` (**attributes only**: `role="log" aria-live="polite"
  aria-relevant="additions" aria-busy={isBusy} aria-label` on the conversation; `aria-current` on the room tabs). `useAriaStream.ts` untouched.
- **live regions**: the conversation is a polite log held `aria-busy` while streaming, so a reader announces the finished reply once
  instead of every token (the stage label already had `aria-live`). Palette announces result count / "Aria is thinking…". Threads
  search announces "Searching…", "Nothing matched", and errors (`role="alert"`).
- **focus**: palette, shortcut sheet (with Tab kept inside), Threads panel (focus → search box, Esc closes unless renaming), and mobile
  nav (focus in on open, back to ☰ on close; the closed off-screen panel is now `inert` — its links were reachable by Tab while invisible)
  all return focus to the opener. Skip-to-main link added. ☰ carries `aria-expanded`/`aria-controls`.
- **focus rings**: `.aria-shell :is(a, button, [role=button|option|menuitem|tab], [tabindex]…):focus-visible` → 2px sage ring; the Ask
  welcome box (CSS `outline:0`, nothing in its place) gets a focus-within ring. Text boxes keep their existing focus styling.
- **reduced motion**: OS `prefers-reduced-motion` now reduces every animation/transition under the shell (it only covered the Ask stylesheet
  and the sidebar spring before). **Parity Q5 switch**: "Reduce motion" in the shortcut sheet (per device, localStorage) does the same
  AND replaces the 3D avatar with a still label (no 18 MB model, no WebGL loop).
- **decision (two implementations)**: the OS setting alone does NOT hide the avatar — that would change what every reduced-motion owner sees
  today without them asking. The explicit switch does. Revertible in one line.
- **sweep**: other avatar renderers — `AriaFloatingPanel.tsx`, `TalkToAria.tsx`, classic Ask page — **not** wired to the switch (outside the
  surfaces named in scope; listed for a later pass). Classic Ask has 0 `aria-live` — not touched (legacy surface).
- **mutation**: removed `aria-busy={isBusy}` → 1 red; removed the `inert` set → 1 red; disabled the avatar `still` branch → 1 red. All restored.
- **gates**: tsc 0 · vitest 384 / 3187 green · eslint 0 · canon rail pass · build NOT run · hook not run.
- **NOT done**: no screen-reader run (no browser here) — wiring proven in source, not heard. `aria-busy` suppression is honoured by
  NVDA/JAWS/VoiceOver to differing degrees; owner/QA should listen once on a phone with VoiceOver.
