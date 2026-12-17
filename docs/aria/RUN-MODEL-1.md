# RUN — MODEL-1 · THE MAIN MODEL WAS RETIRED 17 DAYS AGO

**Date:** 17 Dec 2026 · **Branch:** `main` · **Run by:** Claude in a cloud workspace ·
**Founder instruction:** "change the main model."

---

## THE ONE-SCREEN SUMMARY

**3 phases · 1 item parked (DDL) · 3 commits · 1 push (RULE 21).**

Anthropic retired `claude-sonnet-4-5-20250929` on **30 Nov 2026**. 78 files still sent requests to
it. Every one of those requests has returned 404 `not_found_error` since — the nightly council has
failed every night for 17 nights — and nothing went red.

**The three things worth knowing:**

1. **Every Sonnet call site now names `claude-sonnet-4-6`.** Same price ($3 in / $15 out), same
   request rules as 4.5, already the "current Sonnet" in RULE 8. The retired id survives in six
   files only, as price-table keys and one alias, so historical rows still resolve. A new test goes
   red if a retired id is ever a call target again.
2. **⚠ THIS IS A STOP-GAP, AND IT WAS A CHOICE.** Anthropic's recommended replacement is
   `claude-sonnet-5-5`, which is also cheaper ($2 / $10). It is **not** a drop-in: it rejects
   `temperature`/`top_p`/`top_k` (31 of the 78 files set one), rejects assistant prefill and forced
   `tool_choice`, and thinks by default, which breaks any `content[0].text` read. Swapping to it
   blind would have turned 404s into 400s. **4.6 restores service today; 5.5 is MODEL-2, below.**
   Sonnet 4.6's own retirement is "not sooner than 17 Feb 2027" — MODEL-2 has to land before then.
3. **⚠ NOT ONE REAL REQUEST WAS SENT.** The workspace has no API key. The swap was checked by type
   check, 1,932 tests and reading the docs — not by a call. **The proof is the first
   `claude-sonnet-4-6` row with `success = true` in `aria_ai_calls`**; the nightly council is the
   first scheduled caller. That row did not exist when this file was pushed.

**Founder actions:** top up Gemini (the fallback has returned 402 "prepayment credits are depleted"
since at least 16 Dec) · approve one line of DDL (§ Parked) · confirm the $3/$15 rate (§ P1).

---

## P0 — PREFLIGHT (facts, with where each was read — all on 17 Dec 2026)

| fact | source |
|---|---|
| `claude-sonnet-4-5-20250929`: deprecated 30 Sep 2026, **retired 30 Nov 2026**; replacement `claude-sonnet-5-5`. Retired models return 404 `not_found_error` | Anthropic model-deprecations page |
| `claude-sonnet-4-20250514`: retired 15 Jun 2026 | same |
| `claude-sonnet-4-6`: Active, "not sooner than February 17, 2027" · `claude-haiku-4-5-20251001`: Active | same |
| `claude-opus-4-5-20251101`: deprecated 23 Nov 2026, **retires 22 Jan 2027**; replacement `claude-opus-5-5` | same |
| Sonnet 4.6 price $3 / $15 per MTok, cache read $0.30, 5-min cache write $3.75 — identical to 4.5 | Anthropic pricing page + Sonnet 4.6 overview |
| On 4.6 a request with no `thinking` field runs without thinking; sampling parameters are accepted (the restriction starts at 4.7); same tokenizer as 4.5 | Sonnet 5.5 migration guide · deprecations page · pricing page |
| The one breaking change 4.5 → 4.6: **assistant prefill returns 400** | prompting best-practices page |
| Sonnet 5.5 rules (for MODEL-2) | Sonnet 5.5 migration guide |

**The ledger, `aria_ai_calls`, last 30 days:**
- `claude-sonnet-4-5-20250929` — 19 failed, all "model … was not found". `agents_council` failed
  **once a day, every day, from 30 Nov**.
- ⚠ **The same id also shows one `ok` row a day from `bas_compliance`, each with exactly 190
  output tokens, from 1 Dec.** A retired model cannot have answered. Something logs success for a
  call that did not succeed, or logs a fallback's answer under the requested id. **Not
  investigated here** — it is a different defect (RULE 16 #1).
- `gemini-2.5-flash` — 18 failed with 402 "prepayment credits are depleted".
- `claude-sonnet-4-6` — **0 rows.** `jobs.ts` has routed `judgement` to it since MS15, and nothing
  that ran in 30 days took that route.

**The code:** 127 occurrences in 78 files under `src/` (57 under `src/app/api`). 64 of the 78 call
`messages.create` / `.stream` on the Anthropic SDK directly; 31 set a sampling parameter.
**Prefill:** six of the 78 push an assistant turn. All six were read at the push site
(`chat/route.ts:91,111` · `research/route.ts:69` · `builder/route.ts:117` · `plugins/route.ts:113`
· `providers/anthropic.ts:501`) — each appends the model's own reply to history inside a loop and
is followed by a user or tool turn. None ends a request on an assistant message. *Read, not run.*

---

## P1 — PRICE THE REPLACEMENT BEFORE ANYTHING CALLS IT

`src/lib/aria/cost.ts` and `src/lib/aria-cost-guard.ts` gain a `claude-sonnet-4-6` key at the same
rates; the retired key stays. **Why first:** `aria-cost-guard` skips any model it cannot price
(`if (!p) continue`), so an unpriced Sonnet would have been invisible to the daily budget guard.
`scripts/ai-cost-model.json` gets the key, and its five Sonnet jobs now name 4.6.

⚠ **MS15 says a model added to PRICING needs a founder-verified rate.** This one was read from
Anthropic's pricing page today and equals the rate of the key it sits beside. It is recorded as
*read from source, not founder-confirmed* — `rateCaveatUpdate` in the cost model says the same.

RULE 11: `npx tsx scripts/ai-cost-model.ts` → **AI $0.4824 / business / day as-is — byte-identical
output before and after**, because the rate is the same.

## P2 — THE SWAP

73 files swapped by literal replacement; `answer-council.ts` keeps an alias line for the retired id
beside the new one (an old id must resolve, not throw); `ProjectBuilder.tsx` and `Canvas.tsx` were
still sending `claude-sonnet-4-20250514` (dead since June) and now send 4.6. RULE 8 rewritten with
the old lines kept visible and struck through. Three tests updated to assert the new id **and**
keep asserting that history still prices; none deleted.

## P3 — THE GUARD

`src/lib/ai/retired-models.test.ts`: a retired id may appear only in six named history-only files;
no file may carry one in a `model:` / `model_id:` position; and the allowlist itself must not go
stale. **Mutation:** one route pointed back at the retired id → 2 of 3 red; restored → 3 green.

```
MODEL-1
  files changed        82 (+159 / −136) · new: src/lib/ai/retired-models.test.ts, this log
  sibling sweep        retired ids left under src/: 6 files, all history-only, all on the allowlist.
                       DB: 1 column default names the retired id (parked). CHECK constraints: 0.
  mutation check       guard: 2 red / green either side. No build mutation — nothing structural changed.
  gates                tsc 0 · vitest 1932/1932 (152 files) · cost model unchanged
                       · build: NOT run here (cannot be — RUN-BUILD-MEM-1 §0.4); the deploy build is the check
                       · check:live ⊘ could not check (no .env.local) · pre-push hook: runs at the push
  NOT done, and why    below
```

---

## PARKED — one line of DDL, founder's to approve (RULE 10a)

`public.conversations.aimodel` has the column default `'claude-sonnet-4-5-20250929'`. The three
routes that insert a conversation always pass `aimodel` explicitly, and nothing reads the column
back to choose a model, so the stale default changes no behaviour today. It is still a retired id
sitting in the schema.

```sql
ALTER TABLE public.conversations ALTER COLUMN aimodel SET DEFAULT 'claude-sonnet-4-6';
```

## NOT DONE, AND WHY

- **No real request was sent** — no key in the workspace. See summary item 3.
- **The eval set (`scripts/run-evals.ts`) was not run** — same reason. 4.5 → 4.6 is a model change
  on owner-facing answers; the first eval run after this lands is the baseline for 4.6.
- **The `bas_compliance` rows that log `ok` under a dead model** — a separate defect, recorded above.
- **Opus 4.5** — still works until 22 Jan 2027; not touched.
- **The Gemini fallback** — a billing matter, not code.
- **The 12 Dec report's other two findings** (briefing priority-vocabulary mismatch; the h20 cron's
  400 Header Too Large) — not re-measured, not touched.

## DISCOVERED — changes a later sprint

1. **MODEL-2 — migrate Sonnet to `claude-sonnet-5-5` before 17 Feb 2027, and Opus 4.5 → 5.5 before
   22 Jan 2027.** From Anthropic's migration guide, every call site must: drop `temperature` /
   `top_p` / `top_k`; replace `thinking: {type:"enabled", budget_tokens}` with adaptive thinking +
   `output_config.effort` (and send `{type:"between_tools"}` where up-front thinking must stay off);
   end on a user turn (no prefill); replace forced `tool_choice` with `auto` + strict tools; read
   content blocks **by type**, never `content[0].text`; re-budget `max_tokens` (thinking counts
   toward it; the same text is ~30% more tokens); handle `stop_reason: "refusal"`. It needs a real
   key and the eval set — it cannot be done blind the way this sprint was.
2. **A model retirement is announced 60+ days ahead and this repo had no way to hear it.** The
   guard added here catches a retired id *once someone lists it*. Nothing reads Anthropic's
   deprecations page. A weekly check against it is a small sprint.
3. **`package.json` has `ai@3.4.33` and no `@ai-sdk/anthropic`.** The planning notes describe the
   gateway as built on AI SDK 7. Observation only — reconcile at the next gateway sprint.
