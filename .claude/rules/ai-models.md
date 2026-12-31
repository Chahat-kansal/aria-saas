---
paths:
  - "src/lib/ai/**"
  - "src/lib/aria/**"
  - "src/lib/aria-tools.ts"
  - "src/app/api/**/*.ts"
  - "scripts/ai-cost-model*"
---

# AI model and cost rules

Moved word for word from `CLAUDE.md` on 2026-12-29 to cut what every session loads. **Still binding.** Rule numbers are unchanged.

## 🔒 RULE 8 — AI / MODEL IDs

Use exactly:
- claude-haiku-4-5-20251001
- claude-sonnet-4-6  ← the Sonnet for EVERY call site since MODEL-1 (2026-12-17)
- claude-opus-4-5-20251101  ← ⚠️ DEPRECATED by Anthropic 2026-11-23, **RETIRES 2027-01-22** (replacement `claude-opus-5-5`). 12 files name it.
- *(2026-12-19, MODEL-2 / SUBSTRATE)* Opus call sites now send **`claude-opus-5-5`**; Opus 4.5 is on the retired-models rail (allowed only as a price key, a council alias and the legacy-id map in `src/lib/ai/model-rules.ts`). Bodies for 5.5 models go through `shapeRequestForModel` (no temperature/top_p/top_k, no `enabled` thinking, forced tool_choice → auto on Opus/Sonnet 5.5) and text is read by block type. **`claude-haiku-5-5`** is allowed behind `ARIA_CHEAP_MODEL=claude-haiku-5-5` — default stays `claude-haiku-4-5-20251001`; provider/gateway path only.

**RETIRED — never a call target again. `src/lib/ai/retired-models.test.ts` goes red if one comes back:**
> - ~~claude-sonnet-4-5-20250929  ← still pinned by the core tool-loop provider (providers/anthropic.ts); migrate later~~
>   Retired by Anthropic **2026-11-30**. Every call to it returned 404 `not_found_error` from that day until
>   MODEL-1 — 17 days. It survives ONLY as a price-table key and a council alias, so historical rows still resolve.
> - ~~claude-sonnet-4-20250514~~ — retired 2026-06-15. Two client components were still sending it.

**A model's lifecycle is a dated external fact. Read it from Anthropic's model-deprecations page, never from
this file.** Read 2026-12-17: Sonnet 4.6 "not sooner than February 17, 2027"; Haiku 4.5 active.
Anthropic's recommended Sonnet is `claude-sonnet-5-5` ($2 in / $10 out). **It is NOT a drop-in:** it rejects
`temperature` / `top_p` / `top_k`, assistant prefill and forced `tool_choice`, and it thinks by default, so any
`content[0].text` read breaks. That migration is its own sprint (MODEL-2) — checklist in `docs/aria/RUN-MODEL-1.md`.

> A 2026-08-17 paste listed only `claude-sonnet-4-5-20250929` as current Sonnet. **That list is
> wrong and was rejected** — adopting it would have silently reverted MODEL-ROUTER-UPGRADE. The
> four IDs above are correct.
> *(2026-12-17: true when written. The list above has since changed — MODEL-1.)*

Aria Intelligence Rule: every feature should feed data into briefing/business-brain,
log to aria_ai_calls, and verify aria_autopilot_actions where relevant.

---

## 🔒 RULE 11 — COST ESTIMATION IS PART OF PRE-FLIGHT (from: AI-COST-AUDIT-1)

Any sprint adding or modifying an LLM call must state est. $/business/day in its commit
message, computed via `scripts/ai-cost-model.ts`.

- ✅ Before coding: add/update the job's entry in `scripts/ai-cost-model.json`
  (model, batch?, calls/business/day, est. input/output tokens)
- ✅ Run `npx tsx scripts/ai-cost-model.ts` and quote the resulting $/business/day in the
  commit message — same discipline as the RULE 10 migration-verification dump
- ❌ Never ship a new or changed LLM call without this number in the commit message

**Incident record:** AI-COST-AUDIT-1 (2026-07-13) found ~$20 USD Anthropic spend in ~2 weeks
for ONE business with zero real customers, and that the true breakdown was unknowable after
the fact — three separate unlogged/mispriced call paths (`ai-router.ts`, `model-router.ts`,
`council.ts`'s missing `cost_usd_cents`) meant the DB's own cost ledger undercounted real
spend by roughly half. See `AI-COST-AUDIT-REPORT.md` at repo root.

---

## 🔒 RULE 19 — PROMPT AUTHORING: EXTRACT THE FACT, DON'T FORBID THE SYMPTOM

If you are about to write "NEVER say X" into a prompt, **extract the missing fact instead.** A
prohibition treats the symptom; the model said X because it lacked the fact that makes X wrong.

> ⚠️ **Number collision:** the SETUP-0 source document numbered this "RULE 9". **RULE 9 in this
> file is FULL-SAAS-DEPTH and predates it.** If a paste refers to "RULE 9 — extract the missing
> fact", it means this rule, RULE 19. Do not renumber either one.
