# RUN-M22 — POS-STORE (run of 21 Dec 2026)

Branch `m22-pos-store` (worktree `/home/claude/wt/m22`), from `main` @ `456226f`. Never pushed (brief).

## Summary — for someone who has been away

_(filled in at the end of the run)_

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
