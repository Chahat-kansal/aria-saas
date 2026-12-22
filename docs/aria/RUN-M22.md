# RUN-M22 — POS-STORE (run of 21 Dec 2026)

Branch `m22-pos-store` (worktree `/home/claude/wt/m22`), from `main` @ `456226f`. Never pushed (brief).

## Summary — for someone who has been away

**Done: all 9 phases (P0–P8). Nothing parked. Not pushed.** The POS terminal behaves exactly as before; what
changed is where its state and its requests live, so later work can pull the 4,800-line page apart safely.

| on the terminal page | before | after |
|---|---|---|
| `useState` | 149 | **0** (one store per terminal, 9 slices) |
| `fetch(` | 60 | **0** (60 calls through 51 typed actions) |
| lines | 4,847 | 4,782 |

Proof: the old page and the new one were driven with the same real taps, on the React build the till runs —
**33 of 33 scenarios identical** in every request, storage write, alert, display message and painted screen. The
receipt is on screen before the sale is sent, also when the server never answers.

**The three things to know**
1. **A sale the server refuses is lost without a word.** On `main` today, and unchanged here: the receipt shows, the
   cart clears, nothing is queued and nobody is told. This is the most serious thing the sprint found.
2. **Three small faults on the till today**, also unchanged: "ID verified — complete sale" must be pressed twice;
   "Email receipt" always says there is no email (the customer is cleared first); "Edit price" cannot be opened.
3. **Only a real till can confirm** the scanner, card terminal, receipt printer, cash drawer and customer display
   hardware, and how it feels on the shop's own tablet. The replay runs in a simulated browser.

Reusable: `node scripts/pos/terminal-replay.mjs --base=<ref>` (about 15 seconds, no network, no keys).

---

## PREFLIGHT — measured, not taken from the index row

| claim in the index | measured on `main` @ 456226f |
|---|---|
| "the 4,780-line terminal" | `src/app/pos/(fullscreen)/terminal/page.tsx` = **4,846 lines** |
| "148 `useState`" | **149** `const [x, setX] = useState(...)` declarations (150 grep hits incl. the import line) |
| "59 `fetch(`" | **60** `fetch(` calls |
| "Zustand (installed, unused)" | true: `package.json` `"zustand": "^4.5.5"`, resolved **4.5.7**; **0** imports of `zustand` anywhere in `src/` |
| — | 28 `useEffect`, 13 `useRef`, 5 `useCallback`, 0 `startTransition`/`useTransition`/`useDeferredValue`/`flushSync` |

- **No tables touched.** M22 is client state only: no route, no schema, no request shape changes.
- **Existing helpers:** no store, no state container, no `useStore`-style helper exists for the terminal
  (grep `zustand|createStore|useStore` in `src/` → 0 hits outside this sprint). Nothing to reuse; nothing to
  duplicate.
- **Updaters with side effects** (would behave differently if run eagerly vs at render): searched every
  `setX(prev => { ... })` block body — **3** (`setCart` in addToCartDirect, `setProductGridOrder` in the reset
  handler, `setAppliedDiscounts` in onRedeem). All three are pure. **0** impure updaters.
- **State holding a function** (would be mistaken for an updater): **0** (`trainingOffTimer` holds a timer id).
- **Lazy initialisers** `useState(() => …)`: **0**.

### The design decision this sprint turns on — and why it is not Zustand's `useStore`

Zustand's React binding subscribes through `useSyncExternalStore`, which puts **every** store update on React's
SYNC lane. A `useState` update made after an `await` (the background half of `processSale`, every load effect)
runs on the DEFAULT lane. Moving the terminal's state through `useStore` would therefore change **when** and
**how many times** the page renders — on the sale path. Measured, not assumed (mutation runs in Phase 0):

| subscription | mount renders | add-item (1 click, 4 sets) | after-await sets | identical-value set |
|---|---|---|---|---|
| `useState` (baseline) | 1 | +1 | matches | +0 |
| Zustand `useStore` / `useSyncExternalStore` | **2** | ✗ differs | ✗ differs | ✗ differs |
| **M22 store (chosen)** | 1 | +1 | matches | +0 |

So the state lives in a Zustand **vanilla** store (`zustand/vanilla` `createStore`), one per mounted terminal,
and the page re-renders through **one `useReducer` dispatch called inside each setter's own call stack** — React
assigns that dispatch exactly the lane and batching the replaced `useState` setter would have had. The store is
per-mount (a module-global store would carry a stale cart across navigate-away-and-back; `useState` does not).

Two plausible implementations, no instruction → took the one that preserves observable behaviour (standing table).

---

## PHASE 0 — the store, the setter contract, and the proof harness (no page change)

  files changed        src/lib/pos/terminal-store/store.ts (+new) · use-terminal-store.ts (+new) ·
                       declarations.testkit.ts (+new) · terminal-store.test.ts (+new) ·
                       __fixtures__/terminal-usestate-baseline.json (+new: the 149 pre-M22 declarations,
                       parsed from main @ 456226f) · docs/aria/RUN-M22.md (+new)
  sibling sweep        `zustand|createStore|useStore(` in src/ → 0 pre-existing hits; nothing reused/duplicated
  mutation check       (a) subscription swapped for Zustand's `useStore` → **5 of 13 red** (mount renders 2 vs 1,
                       add-item, after-await, timer, bail-out); (b) same with a hand-rolled useSyncExternalStore →
                       **5 red**; (c) Object.is bail-out removed from the setter → **2 red**. All restored → 13/13.
  gates                tsc: full `npx tsc --noEmit` **OOM-killed (137) twice** — 4–5 parallel agents' tsc runs
                       share 8 GB. Used a **scoped tsc** (`tsc -p` over the repo tsconfig, include = the terminal
                       page + terminal-store/*, i.e. the page and its whole transitive import graph) → **0**.
                       vitest 615 files / 5,560 tests green · eslint (changed files) clean · canon-rail-guard Pass ·
                       eval:ask 451/471 pass^5 (95.8%, floor held — M22 does not touch Ask, no eval tasks added) ·
                       build not run (brief: sandbox too small; Vercel builds) · hook n/a (no push)
  commit               (see git log: "M22 P0")
  NOT done, and why    page untouched in this phase by design — the mechanism is proven first.
  discovered           Zustand's own React binding is NOT a drop-in for 149 useStates on one component; any later
                       sprint that extracts children and subscribes them with `useStore(handle.store, sel)` must
                       re-measure render counts — a child on uSES re-renders on the sync lane.

---

## PHASE 1 — slices `staff` (13) · `register` (9) · `settings` (19) onto the store — 41 of 149

  files changed        terminal/page.tsx (41 declarations `useState` → `posStore.slice('<name>', …)`, + 1 import,
                       + `const posStore = useTerminalStore()` as the first line of TerminalPage) ·
                       store.ts / use-terminal-store.ts (net-change rule, below) · terminal-store.test.ts
  FOUND AND FIXED IN THIS PHASE — a real difference the P0 harness had not exercised:
                       the `register` replay (openRegister error-then-success, as on the page) gave OLD 9 renders /
                       **7 commits**, NEW 9 renders / **9 commits**. A batch that ends where it started (e.g.
                       `setRegisterError('…')` … `setRegisterError(null)`) makes useState render and then bail out
                       WITHOUT committing; the store's version counter always moved, so it committed (children
                       re-rendered, no-deps layout effects ran). Fix: the reducer keeps the same version when no key
                       differs (Object.is) from what the last render read → React bails out exactly as before.
                       New mechanism test for the A→B→A case. After the fix: identical render AND commit counts.
  sibling sweep        `useState` declarations in the three slices: 41 expected, 41 migrated (script asserts the
                       count); 108 remain on useState (asserted by the "exactly the migrated slices" test)
  replay               staff = submitClock (+ auto-close timer) + switchCashier + training toggle; register =
                       openRegister fail→success + closeRegister; settings = layout, grid-order reset updater, Aria
                       chat round-trip, missed-demand save, panels. Each OLD vs NEW vs half-migrated, 2 clicks.
  mutation check       (A) net-change rule disabled → 2 red (A→B→A test, register replay); (B) `openingFloat`
                       initial '200'→'20' on the page → 1 red (declarations); (C) `clockPin` put back on useState →
                       1 red (migrated-slice set). All restored → 17/17.
  gates                scoped tsc 0 (full tsc: OOM 137 again, other agents) · vitest 615/5,564 green · eslint 0 errors,
                       **13 new `react-hooks/exhaustive-deps` warnings** (the plugin knows useState setters are stable
                       but cannot know store setters are; stability is proven by the "setter identity" test — deps
                       arrays deliberately NOT edited: that would be a code change beyond the declaration) ·
                       canon-rail-guard Pass · build not run (brief)
  NOT done, and why    no handler, effect or JSX line touched.

---

## PHASE 2 — slices `data` (16) · `orders` (9) onto the store — 66 of 149

  files changed        terminal/page.tsx (25 declarations) · terminal-store.test.ts (2 replays, migrated set)
  sibling sweep        25 expected, 25 migrated (script-asserted); 83 remain on useState (test-asserted)
  replay               data = boot Promise.all continuation (business, products, parked, low-stock, loading) then
                       handleBusinessChange (switching → refetch → done), outlet toggle, barcode lookup, recentSales
                       updater; orders = order type / floor plan / table, KDS ready-orders Set updater (twice, the
                       second a no-op), online-order poll, scan & go. OLD vs NEW vs half-migrated, 2 clicks each.
  mutation check       (A) setter ignores updater functions → 7 red (incl. every slice replay); (B) `loading` initial
                       true→false on the page → 1 red (declarations). Restored → 19/19.
  gates                scoped tsc 0 · vitest 5,566 green · eslint 0 errors (warnings: see P1 note) · canon Pass
  NOT done, and why    no handler/effect/JSX touched.

---

## PHASE 3 — slice `customer` (11) onto the store — 77 of 149

  files changed        terminal/page.tsx (11 declarations) · terminal-store.test.ts (replay, migrated set)
  sibling sweep        11 expected, 11 migrated; 72 remain on useState
  replay               customer search → attach → scan "replace" prompt → loyalty config → redeem then clear →
                       display suggestion → customer capture → detach (the onSelect(null) shape). OLD/NEW/mixed.
  mutation check       `customer` declaration given the key 'customerSearch' (two variables sharing one store key)
                       → 1 red (key == name). Restored → 20/20.
  gates                scoped tsc 0 · vitest 5,567 green · eslint 0 errors (18 warnings total, see P1) · canon Pass
  NOT done, and why    no handler/effect/JSX touched. Paused here for a usage-limit reset; resumed, main had not
                       touched the terminal page (git log 456226f..main -- page.tsx → 0 commits).

---

## PHASE 4 — slice `itemPrompts` (26) onto the store — 103 of 149

  files changed        terminal/page.tsx (26 declarations) · terminal-store.test.ts (replay, migrated set)
  sibling sweep        26 expected, 26 migrated; 46 remain on useState
  replay               variant sheet (load → choose size/mods/qty updaters → close), simple price, weight, serial,
                       pharmacy, expiry (updater on a nullable), custom item form (updater then reset), bundle,
                       modifier modal/picker, sandwich builder, price override, notes, price check, context menu,
                       age and scam-pause modals. OLD/NEW/mixed.
  mutation check       `variantQty` given an explicit `<number>` type argument it did not have → 1 red (the
                       declaration check compares type arguments too, not only names). Restored → 21/21.
  gates                scoped tsc 0 · vitest 615 files / 5,568 green (first run OOM-killed 137 by the shared
                       memory limit; re-run with --maxWorkers=1, exit 0) · eslint 0 errors (19 warnings, see P1) ·
                       canon Pass

---

## PHASE 5 — slice `payment` (31) onto the store — 134 of 149; and a stale-screen hole in the P1 rule closed

  files changed        terminal/page.tsx (31 declarations) · store.ts + use-terminal-store.ts (commit rule, below) ·
                       terminal-store.test.ts (replay, migrated set, discarded-render test)
  picked up            the page and replay edits were left uncommitted by the previous agent; read line by line,
                       sound, kept.
  FOUND AND FIXED      the P1 net-change rule compared with the last ATTEMPTED render. If React threw a render away
                       and ran it again (a child suspends or throws above the page's own boundary) the second
                       attempt saw "no change" and bailed out: the screen kept the OLD value where useState showed
                       the new one. Reproduced (OLD 'new', NEW 'old'). It now compares with the last COMMITTED
                       render, recorded in an insertion effect. No path on today's page was seen to hit it.
  sibling sweep        31 expected, 31 migrated; 15 remain on useState
  replay               tender + gift-card check → processSale's synchronous block → background receipt patch →
                       refund → layby → parked → split bill. OLD/NEW/mixed, 2 clicks.
  mutation check       (A) commit rule put back to "last attempted" → 1 red; (B) `processing` initial false→true → 1
                       red. Restored → 23/23.
  NOT done, and why    no handler/effect/JSX touched.

---

## MERGE — local `main` into the branch (after P5)

  87 commits behind; clean merge. `main` had changed one line of the terminal page (STEAL-1: `customer_id` in the
  display payload); it is kept. All replays re-run on the merged tree before going on → 23/23.

---

## PHASE 6 — slice `cart` (15), the hot path — **149 of 149; 0 `useState` left on the page**

  files changed        terminal/page.tsx (15 declarations, `useState` dropped from the react import) ·
                       terminal-store.test.ts (cart replay, tap-before-background test)
  sibling sweep        15 expected, 15 migrated; `grep -c useState page.tsx` → 1, a comment
  whole-page proof     mechanically turning the 149 `posStore.slice<T>('k', init)` back into `useState<T>(init)` and
                       diffing against `main`'s page leaves exactly 5 lines: the react import, the store import with
                       its comment, and the `useTerminalStore()` line with its comment. Nothing else differs.
  replay               tap, tap, tap (addToCartDirect) → qty/remove → discounts → suggestions → clearSale → the next
                       customer's first item while the last sale's POST is still out. OLD/NEW/mixed, 2 clicks.
  the right React      vitest resolves npm react **18.2.0**; the till runs the build **Next 14.2.35 ships
                       (18.3.0-canary-178c267a4e)**. The whole suite was bundled against that build and run in both
                       its development and production forms: 25/25 and 25/25. One difference exists on npm 18.2 only
                       (a tap that lands before a background update has rendered is painted together with it, not in
                       two paints); on the build the till runs, OLD and NEW are identical there too.
  mutation check       (A) `ageVerified` initial false→true → 1 red; (B) updaters fed the last RENDERED value rather
                       than the current one (the lost-item bug: two quick taps, one line) → 11 red. Restored → 25/25.
  gates                scoped tsc 0 · eslint 0 errors (19 warnings, see P1)
  NOT done, and why    no handler/effect/JSX touched.

---

## PHASE 7 — typed actions: the sale path and money — 24 of 60 `fetch(` moved, 36 left

  files changed        terminal-store/actions.ts (+new: all the terminal's requests, one typed action each) ·
                       terminal/page.tsx (24 calls + 1 import; the `endpoint` line in submitClock moved into the
                       `clock` action) · terminal-actions.test.ts (+new) · __fixtures__/terminal-fetch-baseline.json
                       (+new: the 60 original expressions) · scripts/pos/terminal-replay.mjs (+new)
  what an action is    the fetch it replaced: same URL, method, headers, body bytes; it returns fetch's own promise.
                       Not `async` (that would add ticks and could reorder two requests), no error handling, no state.
                       What a failure means stays at each call site, untouched. Request bodies are typed; responses
                       are still read as before (untyped) — typing them would have meant editing the handlers.
  whole-page proof     replacing every request call by its number and undoing the slices leaves `main`'s page plus
                       6 lines minus 2 (imports, the store line, comments, `endpoint`). So order, awaits, catches and
                       everything between the calls are untouched.
  contract test        all 60 old expressions and the 60 current ones are evaluated with the same variables, twice
                       (every value set; the other branch of every `??`/`||`/ternary): URL, method, headers, body equal.
  FULL REPLAY          `node scripts/pos/terminal-replay.mjs --base=main` bundles main's page and this one with the
                       real components on Next's React build, mounts both in jsdom against one scripted server on one
                       virtual clock, and drives real clicks, typing and scanner keys. Compared: every request, every
                       browser-storage write, alert, customer-display message, and every screen painted.
                       **23/23 scenarios identical**: card, cash, split, gift card, direct deposit, store credit
                       (refused), age-restricted, training, loyalty refused; sale with a server that never answers,
                       drops, errors, or answers rubbish; park/restore/clear; layby; refund; cashier switch, close and
                       reopen; variants, product/unknown barcode, loyalty code; every load failing; business switch.
                       In each payment the receipt is asserted on screen in the same task as the tap.
  one difference       NEW does one FEWER render pass at boot (18/17 …): React sometimes runs a wasted pass when
                       useState is set to the value it already has; the store skips it. Nothing painted differs.
  mutation check       (A) one awaited request put before the receipt → sale-path test red AND replay red; (B) loyalty
                       earn sent as PATCH → #42 red AND replay red; (C) `sendSale` made async → 1 red. Restored.
  gates                scoped tsc 0 · eslint 0 errors · vitest on pos/loyalty/compute/motion 600 green
  discovered           both of these are on `main` today and are preserved, not fixed (RULE 0/18):
                       (1) if the server refuses or never gets a card/cash sale, the till shows the receipt, clears
                       the cart and says nothing — the sale is lost silently (`if (d.error || !d.sale) return`, and an
                       empty catch). (2) "ID verified — complete sale" must be pressed TWICE: the first press calls
                       processSale with the old `ageVerified` and the question comes straight back.

---

## PHASE 8 — typed actions: everything else — **60 of 60 moved; 0 `fetch(` left on the page**

  files changed        terminal/page.tsx (36 calls) · terminal-actions.test.ts (0 inline asserted; every action used) ·
                       scripts/pos/terminal-replay.mjs (10 more scenarios)
  sibling sweep        `grep -c "fetch(" page.tsx` → 0. The page's child components make their own requests
                       (scan-and-go/redeem, page-insight, promotions/applicable …): outside M22, listed not touched.
  replay               **33/33 scenarios identical**, 51 distinct requests: P7's 23 plus Aria chat (and offline), missed
                       demand, display suggestion shown/skipped, clock in (and offline), batch decrement (and refused),
                       new expiry date, price override, scan and go, layout reset (and a failed save), café online
                       orders and modifiers, offline sales waiting (one accepted, one refused).
  is the tool blind?   No: run against 456226f (before STEAL-1) it reports STEAL-1's one added field in every scenario.
  not reachable        two requests cannot be reached by tapping, on `main` or here, so only the contract test covers
                       them: "Edit price" (nothing ever opens the product context menu), and "Email receipt" (the
                       sale clears the customer first, so the button always answers "No customer email on file").
  mutation check       (A) two boot loads swapped → 2 red AND 0/33 in the replay; (B) customer search always sending
                       `&business_id=` → #22 red. Restored → 90/90.
  gates (final tree)   full `tsc --noEmit` via tsc-queue.sh: **TSC_EXIT=0**. Before that it ran out of memory (5 GB
                       heap) on every attempt: `main`'s build cache names node_modules by a path this worktree does
                       not have, so nothing was reused. Rewriting that path in the copied cache fixed it; every file is
                       still hash-checked, and the four M22 files' hashes were confirmed in the result.
                       full vitest **0** (682 files, 6,310 tests) · eslint 0 errors (19 warnings, see P1) · canon rail
                       **0** · terminal-store suite on Next's production React **0** (25/25) · replay **0** (33/33).
                       NOT run: `npm run build` (brief: Vercel builds it), pre-push hook (no push), `check:live`, any
                       real browser or device.
  NOT done, and why    responses stay untyped; the 19 exhaustive-deps warnings stay (editing dependency arrays is a
                       behaviour change); no component was pulled out of the page — that is the next sprint's work.
  for a later sprint   the unsaved-sale silence belongs to POS-OFFLINE. `searchCustomers` keeps the business id from
                       first render (null), so the search never sends `business_id`; the server scopes it.
