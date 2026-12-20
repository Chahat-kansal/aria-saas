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
