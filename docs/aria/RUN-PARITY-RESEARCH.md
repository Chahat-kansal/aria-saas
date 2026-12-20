# RUN — PARITY-RESEARCH (web search, citations, research mode)

Branch `parity-research` from `main` @ `469e764`. Worktree `/home/claude/wt/research`. Autonomous (RULE 20).
Not pushed (coordinator instruction). DDL: none applied.

## Summary (updated at the end of the run)

_Written incrementally; see the per-phase sections below._

## Preflight — facts read live, 20 Dec 2026

**Anthropic docs (WebFetch of platform.claude.com/docs, 20 Dec 2026):**

| fact | value |
|---|---|
| web search tool types | `web_search_20250305`, `_20260209` (dynamic filtering), `_20260318` (adds `response_inclusion`) |
| web fetch tool types | `web_fetch_20250910`, `_20260209`, `_20260309` (`use_cache`), `_20260318` |
| request | `{type, name:'web_search', max_uses, allowed_domains \| blocked_domains (not both → 400), user_location{type:'approximate', city, region, country(ISO-2), timezone}, allowed_callers}` |
| allowed_callers | defaults to `["code_execution_20260120"]` on 20260209+; must be `["direct"]` for models without programmatic tool calling, or 400. Dynamic filtering needs Claude 4.6+. `"direct"` is also the only ZDR-eligible setting. |
| response | `server_tool_use` → `web_search_tool_result{content:[web_search_result{url,title,page_age,encrypted_content}]}` → `text` blocks with `citations[web_search_result_location{url,title,cited_text ≤150 chars,encrypted_index}]` |
| errors | HTTP 200 with `web_search_tool_result_error{error_code}`: too_many_requests, invalid_tool_input, max_uses_exceeded, query_too_long, request_too_large, unavailable |
| fetch | only URLs that appeared in a USER message or prior tool result; `url_not_allowed` covers robots.txt and private addresses; text pages come back as plain text, PDFs base64; citations off by default |
| usage | `usage.server_tool_use.web_search_requests` / `web_fetch_requests` |
| price | web search **US$10 per 1,000 searches** + tokens; a failed search is not billed. Web fetch: tokens only. Code execution free with a 20260209+ search/fetch tool in the request. |
| display | citations must be shown to end users when output is shown directly |

**UNVERIFIED:** that `claude-haiku-4-5-20251001` reports `capabilities.server_tools.web_search.supported` in the Models API (needs a live key — not called). Fallback documented: `ARIA_SEARCH_MODEL=claude-sonnet-4-6`.

**Live database (Supabase MCP, read-only):**
- `aria_ai_calls` already has `cost_tag` (CHECK `^[a-z0-9][a-z0-9_:.-]{0,63}$`), `cost_usd_micros` (CHECK ≥0 or NULL) and `search_units` (default 0). `role` CHECK includes `search`; `provider` CHECK includes `anthropic`, `tavily`. **No DDL needed.**
- `aria_user_tasks` (the durable job table): status CHECK `queued|running|needs_input|done|failed|cancelled`; `spec jsonb`, `steps jsonb`, `progress_step`, `output_id → aria_task_outputs`.
- `aria_task_outputs`: `output_kind` CHECK includes `document`; status CHECK `ready|generating|failed|partial|unable|needs_input`, with `aria_task_outputs_honest_status_note` requiring a note on partial/unable/needs_input.
- `aria_daily_spend` + RPC `track_aria_spend(p_business_id, p_cost_cents, p_kind)` — `kind='web_search'` increments `web_search_count`.

**What already existed (RULE 16 #3 — reports understate):**
- A Tavily-backed `web_search` client tool and a direct `fetch_url` in `src/lib/aria-tools.ts`, offered in the main and general Ask lanes.
- A per-plan daily web-search limit in `src/lib/aria/cost-guard.ts` (starter 30/day … enterprise 1,000/day) — **never checked before a search ran**; main.ts only counted searches afterwards.
- `RESEARCH_TRIGGERS` in `pipeline/features.ts` and a "WEB RESEARCH REQUIRED" prompt addendum in main.ts.
- The durable job mechanism: `aria_user_tasks` + `waitUntil(fetch('/api/aria/process-user-task'))` (300 s), cancel via `PATCH /api/owner/jobs/[id]`.
- 30 route-level `web_search_20250305` server-tool call sites (price-check, briefing, roster, …) — outside this sprint's domain, listed under P1 sweep.

## PHASE 1 — search provider layer

**SCOPE.** `src/lib/ai/server-tools.ts` (transport, in a gateway home so the BRAIN-0 direct-caller ratchet does not grow); `src/lib/aria/search/{config,anthropic,tavily,index}.ts`; `web_search` and `fetch_url` in `aria-tools.ts` routed through it; `AiCallRow` gains optional `cost_tag`, `cost_usd_micros`, `search_units`; main.ts stops double-counting searches.

- Provider by env: `ARIA_SEARCH_PROVIDER` (anthropic|tavily|none); unset → Anthropic when `ANTHROPIC_API_KEY` is set, else Tavily when `TAVILY_API_KEY`, else "not connected" (honest text, no call).
- Anthropic search: one cheap-model turn per search (`max_uses: 1`, `allowed_callers: ["direct"]`, `user_location` country AU), results parsed into the exact Tavily-era shape `{title,url,snippet,published_date}`; snippet = the text the model quoted (`cited_text`), blank when not quoted — never invented.
- Fetch: Anthropic `web_fetch_20260318` by default (`max_content_tokens` 4,000 / 25,000 for full_text); the old direct fetch kept for `links`/`tables`, for `ARIA_FETCH_PROVIDER=direct`, and as the fallback when Anthropic is down — **but not** when Anthropic refused the URL (robots.txt / private address), and domain rules are enforced on the direct path too.
- Domain lists: `ARIA_SEARCH_ALLOWED_DOMAINS` / `ARIA_SEARCH_BLOCKED_DOMAINS`; both set → allow-list wins with a logged warning (the API 400s on both).
- Cap: the plan's `checkSpendAllowed(bid,'web_search')` BEFORE the paid call, plus optional `ARIA_SEARCH_DAILY_CAP`. When spent: "Search limit reached for today — <reason> …", no call, a `success:false` ledger row with cost 0.
- Ledger: one `aria_ai_calls` row per search/fetch — `role 'search'`, `cost_tag 'search:web' | 'search:fetch'`, `search_units`, `cost_usd_micros` = tokens × model rate + 10,000 µ$ per billed search; Tavily cost **NULL (unknown: plan credits)**, never 0.

**DECISIONS (standing table).** Two implementations were possible for the Anthropic search: (a) put the server tool straight into the main tool loop, (b) wrap each search in its own small call behind the existing client tool. (b) taken: it keeps the tool contract every lane already uses, lets the cap run before each billed search, and logs each search with its own cost. Logged.

**SWEEP.** `web_search_20250305` server-tool literals outside this layer: **30** files (`src/app/api/aria/*` routes, `chat`, `public/instore/recipe`, `web-search-tools.ts`). They bypass the cap and log no `search:*` row. Not in this sprint's file domain — listed, not touched. `executePOSTool('web_search'|'fetch_url')` callers: 4 (main, general, response-validator, reliability-answerer — the last refuses both by construction); all now go through the layer. `trackSpend(…,'web_search')`: 1 (main.ts) — replaced by the layer's own count.

**MUTATION.** Disabled the plan-cap branch (`if (!gate.allowed)` → `if (false)`): 1 of 19 search tests red ("CAP — a spent plan limit makes NO paid call…"). Restored: 19/19.

**GATES.** vitest: search + ai + pipeline + strategies + reliability = 437 tests green (one self-inflicted red fixed: the test named a retired model id as its "bad model" example, which the retired-models rail correctly refused). eslint on changed files: 0. canon rail (`--working-tree`): pass. Scoped `tsc` over every changed file and its imports: 0. **Full `tsc --noEmit`: OOM-killed 4 times** (shared 8 GB memcg; other agents' tsc/vitest running) — run on the final tree at the end of the sprint, see Summary. `npm run build` skipped per coordinator.

**RULE 11.** `scripts/ai-cost-model.json` + `parity_research_web_search` (low $0.03 / mid $0.11 / high $0.85 per business per day). `npx tsx scripts/ai-cost-model.ts`: AI as-is **$1.2341 → $1.3441/biz/day** (+$0.11 mid).

**NOT DONE.** The 30 route-level `web_search_20250305` call sites (outside domain). Model-capability check against the live Models API (needs a key). No live search was run (no paid calls in tests, per instruction).

**COMMIT.** `4008026`.

## PHASE 2 — web search in Ask: switch, automatic web turns, citation chips, web ≠ business figures

**SCOPE.**
- `web_search` body field (route.ts; only a literal `true`, multipart `'true'`) → `ParsedTurn.webMode` → `TurnInput.webMode`.
- `decide()`: web mode drops the council candidate (it has no web tools), so the main tool loop answers and searches. Off → byte-identical lane list.
- `src/lib/aria/search/web-answer.ts`: `wantsWebSearch()` (supplier/competitor prices, menus, regulations/award rates, weather, news, events — ledger questions do not match), `webTurnFacts()` (RULE 19 facts: which figures are web, which are the owner's), `webSourcesFromToolCalls()`, `applyWebCitations()`.
- main.ts: a web turn (switch on, or `wantsWebSearch`) gets the facts; on the slim lookup path it also gets `web_search`/`fetch_url` back (the slim set has none). After `verify()`: every line stating a figure found only in a web result gets that result's `[Source: Title](URL)`; a figure present in the business tool results or prompts is never relabelled; an answer that used web results but cites none gets a "Sources (web)" line (Anthropic's display requirement).
- general lane: the same citation pass (it also offers `web_search`).
- UI (additive): "Search the web" switch beside Quick/Think (per device, `aria.ask.webSearch`); the body carries `web_search: true` only when on. `AnswerMarkdown` draws `[Source: …](https://…)` links as chips — "web · site", title on hover, new tab. CSS `.ax-webchip` in the sage/forest palette.

**NOT-SCOPE.** No change to `verify()` or the provenance ledger (web tool results still count as "shown" numbers, so a cited web figure is not refused). No change to the council. The 30 route-level searches. No business figures inside a web citation.

**SWEEP.** Lanes that offer `web_search`: 2 (main, general) — both get the citation pass. Places a client sends Ask turns with `depth`: 1 (AskAriaTransition) — the only place `web_search` is sent. `[Source:` renderers: 1 (AnswerMarkdown).

**MUTATIONS.** (1) Removed the business-number guard in `applyWebCitations` → "SEPARATION — a figure that is in the business data is NEVER given a web citation" red (1/24). (2) `if (input.webMode === true)` → `if (false)` in decide → "webMode skips the council" red (1/24). Both restored: 24/24.

**GATES.** vitest: 77 files / 967 tests green (every test touching the Ask route, AnswerMarkdown, AskAriaTransition, pipeline and strategies, plus search). Scoped tsc over all changed files: 0. eslint changed: 0. Full tsc: see Summary.

**RULE 11.** + `parity_research_web_turn_facts` (mid $0.0016/biz/day). ai-cost-model as-is **$1.3441 → $1.3457/biz/day**.

**NOT DONE / NOT VERIFIED.** The chip and the switch were **not rendered in a browser** (no cloud browser, no dev session in this run) — the chip markup is exercised only through its pure helpers. The founder should check: Ask → "Search the web" on → ask "what are cafés in Fitzroy charging for a flat white" → expect "web · site" chips that open the page, and no chip on the owner's own figures.
