# RUN-SIM-1: decision tools

Branch `sim-1` from `main` 6403c959, worktree `/home/claude/wt/sim`, 23 Dec 2026, autonomous. Not pushed. No DDL, no production writes.

## Summary

Ask a question that turns on numbers ("is it worth opening Sundays?") and Aria now builds a tool for that exact question instead of a page of prose. The answer sits at the top in plain words and changes as each input is moved. Nothing is sent anywhere and no AI is called after it is made.

- **Phases done:** P1 routing, P2 spec and page, P3 build, check, change, downloads, P4 phone layout, P5 evals. None parked.
- **Nothing to switch on.** No env var, no table, no new library.

**The three things to know**
1. **No live model has written one of these yet.** There was no API key here. The eight test tools were written by hand in the model's format, so the engine is proven and the model's design skill is not. Ask one real question first.
2. **Expect blanks.** A wage, a rent or a cost that is not on record starts empty and the tool says which boxes to fill. That is deliberate: the model may not type a business fact.
3. **A decision question gets the tool in place of the written answer it used to get.** "Just tell me …", Think, web search, an attachment or an @-mention still gets words.

## How it works

One engine, not two. A decision tool is a PARITY-8 mini-app (`tool_app`) with a `decision` part: same artifact row and versions, same sealed iframe, same formula parser, same saved data.

| step | where |
|---|---|
| words or a tool (pure, no added time on other questions) | `mini-app/decision-route.ts`, offered in `run-turn.ts` |
| facts: matched products, cost, weekly units, stock by outlet, average sale, labour per hour | `mini-app/decision-facts.ts` (`computeVelocity`, `resolveCostBatch`) |
| the model's one spec | `mini-app/decision-writer.ts` |
| closed re-read, who may set a number, self-check | `mini-app/decision.ts` |
| evaluate, verdict, turning points, break-even | `mini-app/decision-core.ts`, the same source on the server and in the page |
| page | `mini-app/decision-runtime.ts`, spliced into `runtime.ts` |
| spreadsheet with live formulas | `mini-app/decision-xlsx.ts` |

**Numbers.** Record values come from the ledger with the source shown, from the owner's own message, or start blank. The model may pre-set only the choice being weighed and what-if percentages. A constant inside a formula or a verdict cut-off that is not plain arithmetic is refused.

**Self-check.** Every formula runs at the start, each preset, each input at both ends, all-low, all-high and 160 fixed mixed points. It fails a tool whose answer can never change, whose result is not a real number, or whose sentence can say the opposite of its figure. Faults go back once, to Sonnet. If the tool still fails it is recorded as failed and not shown.

**Changing it.** "add a weekend penalty rate" straight after a tool makes a new version and reports what happened. Refresh and restore use no model.

## Gates

| gate | result |
|---|---|
| tsc, full project | see the last line of this file |
| vitest, full | exit 1: 5,632 passed, 1 failed, 1 file could not load. See below |
| eslint, changed files | 0 |
| eval:ask | 488/508, exit 0. The 20 failures are the same 20 as main (472/492). Floor raised 472 to 488 |
| canon rail | pass |

**The full vitest run was red, and both causes were followed up.** `business-expenses/replace-all` failed under load and passes alone (6/6). `decision.test.ts` could not load because `decision.ts` had been overwritten mid-run (next section). After the rebuild, `src/lib/artifacts` is 161/161.

**Mutation checks:** model may type a business fact, 2 red. Blank counted as zero, 4 red. Unsure question not checked, 1 red. Contradiction repair off, 1 red.

**Rendered:** `npx tsx scripts/render-decision-tools.ts <dir>`: 8 tools, 375 and 412 px, 3 states each, 48 of 48 clean (no sideways scroll, no clipped text, controls at least 44 px, no page errors, no requests). Screenshots looked at by eye.

**Spreadsheet:** 72 workbooks recalculated in LibreOffice with stored results removed: 306 of 306 results, and every answer and sentence, equal the page. This found a real bug: a result built with `if()` showed 0 on the page while its inputs were blank. Fixed and tested.

## What went wrong in this run

My mutation script used `/tmp/mut.bak`, and the gaps1 session used the same path. Its file was copied over my uncommitted `decision.ts`, which I rebuilt. Searches found none of my text in any other worktree, and its `goal-files.ts` holds its own content; that session should still check that file is its latest version. Use a private temp directory for this.

## Cost (RULE 11)

About $0.038 a tool (Haiku draft, Sonnet repair on an assumed 30%), **+$0.018 per business per day** mid, not netted against the council turn it replaces. Estimate, `sim1_decision_tool` in `scripts/ai-cost-model.json`.

## Not done

- No live model call, no signed-in browser. The Ask card and the chat change are covered by tests, not clicked.
- Charts are not in the spreadsheet. Break-even is on the page only.
- The downloaded web page opens with the starting values, not the owner's changes.
- No repeating rows (one line per staff member) in a decision tool.
- A share link's view of a decision tool was not checked.
- `npm run build` not run (brief).

## Sweep

`artifact_mini_app` callers: 1 before, 3 now. Number formatter: 1 copy, moved from `runtime.ts` to `decision-core.ts` and shared, and mini-apps now print 12,500 for 12500. `RESERVED` key names: a decision input may be called `price`; an ordinary mini-app still may not.
