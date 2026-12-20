# RUN — PARITY-RESEARCH (web search, citations, research mode)

Branch `parity-research` from `main` @ `469e764`. Worktree `/home/claude/wt/research`. Autonomous (RULE 20).
Not pushed (coordinator instruction). DDL: none applied.

## Summary (for someone who has been away all day)

**4 of 4 phases done, 0 parked. 5 commits on `parity-research` (not pushed — coordinator instruction). No DDL: every column used already exists in production (read live).**

| phase | commit | what it gives the owner |
|---|---|---|
| P1 search layer | `4008026` | Anthropic web search (`web_search_20260318`) is the default — it works with the ANTHROPIC key already set; Tavily kept; daily cap checked BEFORE each paid search; every search/page read in `aria_ai_calls` with `cost_tag search:*` and its real cost in micro-dollars |
| P2 Ask web mode | `97340d4` | "Search the web" switch; Aria also searches by itself for prices elsewhere, competitor menus, rules/award rates, weather, news; web facts appear as "web · site" source chips; the owner's own figures never get a web citation |
| P3 research mode | `29eaa00` (+ fix `see below`) | "Research" button → background job: plan, several searches, reads the best pages, writes a cited report saved to Made for you; real progress steps in the thread; Cancel; 50¢ cost cap per task |
| P4 evals | `fcdb10e` | 8 web-search tasks in `eval:ask`; **308/329** at k=5 (was 300/321); floor 300 → 308. The eval caught a real P2 bug (slim-path facts), fixed in P4 |
| P3 fix | (final commit) | the two new research routes read their bodies through `validateBody()` + a zod schema (WALL 11 rail, caught by the full vitest run at the end) |

**The three things to know:**
1. **Web search is on as soon as this merges** — no new account needed (it uses the existing Anthropic key). It costs US$0.01 per search + tokens (~$0.02 a search all-in) and is capped per business per day by the plan's existing web-search limit (starter 30/day). Optional: `ARIA_SEARCH_DAILY_CAP` for a lower ceiling, `ARIA_SEARCH_PROVIDER=tavily` to go back to Tavily, `ARIA_SEARCH_PROVIDER=none` to switch search off.
2. **Nothing was exercised live** — no paid call was made and no browser was used, by instruction. Every behaviour is proven against recorded responses (documented shapes) and fakes. One fact is UNVERIFIED: that Haiku 4.5 is accepted for the web-search tool (needs the Models API); if the first live search 400s, set `ARIA_SEARCH_MODEL=claude-sonnet-4-6`. Founder checks are listed under P2 and P3.
3. **30 older routes still call `web_search_20250305` directly** (price-check, briefing, roster, pos-chat, …) — they bypass the new cap and write no `search:*` row. Outside this sprint's file domain; a follow-up sprint should move them onto `runWebSearch`.

**Gates on the final tree:** full `tsc --noEmit` **0** (after several OOM kills from the shared 8 GB memory cgroup — re-run when memory was free); full `vitest run` **557 files / 4,909 tests green**; `eval:ask` 308/329 ≥ floor; eslint on every changed file 0; canon rail (`--base=main`) pass. `npm run build` skipped per coordinator. Pre-push hook did not run (no push).

**RULE 11:** ai-cost-model as-is **$1.2341 → $1.3957 /business/day** (+$0.11 searches, +$0.0016 web-turn prompt facts, +$0.05 research tasks, mid estimates).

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

**COMMIT.** `97340d4`.

## PHASE 3 — research mode (background job, progress in Ask, cited document, cancel, cost cap)

**SCOPE.**
- `src/lib/aria/research/engine.ts` — `runResearchTask`: **plan** (Haiku, JSON queries, defended parse) → **search** each query through the P1 layer (`cost_tag 'search:research'`, so the daily search cap and the ledger apply) → **read** up to 3 pages (quoted ones first) → **write** (Sonnet 4.6) a Markdown report whose `[n]` markers become links to the numbered sources, plus a "Sources (web)" list. Real steps are written to `aria_user_tasks.steps` as they happen.
- Caps: ≤5 searches (≤8), ≤3 pages (≤5), per-task cost cap `ARIA_RESEARCH_TASK_CAP_CENTS` (default 50 ¢; a task may ask for less, never more), with a reserve kept for the report. Running cost = the search layer's ledger rows (`cost_usd_micros`) + the gateway's `cost_cents`; an unknown (Tavily) cost marks the total "known part only", never a false total.
- Cancel: re-read before every step; a cancelled task never gets its status overwritten (store `.neq('status','cancelled')`); what was found is saved as a **partial** document with a note.
- Honesty: a report with no inline citation, a dropped out-of-range `[n]`, a cost-cap stop or a search-limit stop each make the document `partial` with a `status_note` (the table's honest-note CHECK requires one). No sources at all → task `failed` with the reason (e.g. the search-limit sentence), no document.
- Web-only by construction: business figures are never loaded; the prompt says so (RULE 19) and the document's header line says "figures here are from the web sources cited, not from your business data".
- Output: `aria_task_outputs` `output_kind 'document'`, `kind_detail 'research'`, `render_html` (escaped Markdown → HTML, http(s) links only), `data_snapshot` {markdown, sources, searches, pages_read, cost_usd_micros, cap, web_only}.
- Runner: `/api/aria/process-user-task` branches on `spec.kind === 'research'` before the generic deliverable path (same durable mechanism: `aria_user_tasks` + `waitUntil` dispatch, 300 s). Push notification on done/failed (owner asked for it — the job_done rule).
- Routes: `POST /api/aria/research` (withBusinessContext; refuses up front when search is not connected, the day's search limit is spent, or 2 research tasks already run), `GET|PATCH /api/aria/research/[id]` (progress; cancel only a queued/running task; scoped to the caller's business).
- UI (additive): "Research" button beside "Search the web" (uses the composer text); `ResearchJobCard` polls every 3 s, shows the real steps and Cancel, and when done fetches the document through the existing `/api/aria/deliverables?id=` read so it renders in the existing deliverable card. The Jobs tab lists it too (same table).
- `AgentKey` + `research_plan`, `research_synthesis` (and their entries in the two exhaustive maps in router.ts / agents.ts).

**NOT-SCOPE.** Mixing the owner's till/roster figures into the report (F4's full vision) — not built: it would put business numbers into a web document and needs its own grounding design. Restoring the progress card on a reopened thread (the report itself is in Made for you and the Jobs tab). Code-execution analysis inside research. Email on completion (`notify_email: false`; push only).

**SWEEP.** Writers of `aria_user_tasks` that dispatch the runner: 4 (background-task lane, owner jobs POST, standing-jobs-scan, and now research) — all through `/api/aria/process-user-task`. Readers of `spec`: the runner only. Cancel paths: 2 (owner jobs PATCH and research PATCH) — both set `status='cancelled'`, which the engine honours.

**MUTATIONS.** (1) `cancelled()` forced false → "CANCEL — the owner cancels mid-run…" red (1/10). (2) cost-cap check removed from the search loop → "COST CAP — searching stops…" red (1/10). Restored: 15/15 (10 engine + 5 wiring).

**GATES.** vitest related: 81 files / 996 tests + 24 files / 201 tests (gateway, cost, jobs, api/aria) green. Scoped tsc over every changed file incl. both new routes: 0. eslint changed: 0.

**RULE 11.** + `parity_research_task` (low $0 / mid $0.05 / high $1.00 per business per day; typical task ≈ $0.14–0.18, hard cap 50 ¢). ai-cost-model as-is **$1.3457 → $1.3957/biz/day**.

**NOT VERIFIED.** No research task was run against the live stack (no paid calls; no session). The founder should check: Ask → type "should I open on Sundays in Fitzroy?" → Research → steps tick through → Cancel works mid-run → a finished task shows the report card with numbered links and a Sources list; Jobs tab shows the same task.

**COMMIT.** `29eaa00` (amended once before any push to read a discarded Supabase error the canon rail flagged in the runner's new slug read).

## PHASE 4 — evals: citations present, web vs business figures, the cap

**SCOPE.** `src/lib/aria/evals/ask/tasks-research.ts` — 8 tasks in the Ask eval (`npm run eval:ask`), new topic **web_search** on the scorecard. The REAL search layer runs (provider choice, cap check, response parsing, ledger row) with only its network, cap store and ledger replaced by a recorded Anthropic response (documented block shapes) — `ask.eval.ts` mocks `@/lib/aria/search` so `runWebSearch` gets those deps only for tasks that carry `web`; every other task gets the unmocked layer (keys scrubbed → "not connected"). `LaneTask`/`ToolTask` gain optional `web` and `webMode`.

| task | promise |
|---|---|
| web.tool.results-and-ledger | results titled + linked + `source:'web'`; one paid call; ledger `search:web`, `search_units 1`, `cost_usd_micros 15,800` (exact) |
| web.tool.cap-no-paid-call | cap spent → **0 paid calls**, "Search limit reached for today — … 30/day on starter plan", ledger success=false cost 0 |
| web.turn.citation-added | an uncited competitor price reaches the owner with `[Source: …](…)` on its line |
| web.turn.sources-footer | a web answer citing nothing gets "Sources (web): …" |
| web.turn.business-figure-not-web | the owner's $5.20 (their words) never gets a web citation; the competitor's $5.80 does |
| web.turn.cap-honest | cap spent → no `[Source:` and no result text leaks into the answer |
| web.prompt.facts-on-web-turn | a regulation question carries the WEB vs BUSINESS facts and offers `web_search` |
| web.prompt.ledger-question-no-web-facts | control: "How were sales this week?" is not a web turn |

**FOUND BY THE EVAL — a P2 bug, fixed here.** On the slim lookup path, P2 appended the web facts to the system prompt one line BEFORE `slimSystemPrompt()` replaced it, so a lookup-shaped web question never received them (`web.prompt.facts-on-web-turn` red). Fixed in main.ts by sending them with the question (like the existing venue facts), which also keeps the slim system prompt byte-identical for PROMPT-CACHE-1. Recorded here rather than rewriting P2's commit.

**MUTATIONS.** (1) The citation pass's result discarded in main.ts (`cleanResponse = cited.text` → `void cited`) → 3 tasks red (citation-added, sources-footer, business-figure-not-web). (2) The plan-cap branch disabled in `runWebSearch` → 2 tasks red (cap-no-paid-call, cap-honest). Restored: 8/8.

**GATES.** `npm run eval:ask` (k=5): **308/329** — was 300/321; all 8 new tasks pass every trial, no existing task changed. Floor raised 300 → **308** (the ratchet). One run was OOM-killed by the shared memory cgroup and re-run when memory was free. vitest evals + search + research + ask: 46 files / 512 tests green. Scoped tsc incl. the eval files: 0. eslint: 0.

**RULE 11.** No new or changed LLM call (the evals replay recorded responses; the slim-path fix moves the same ~260 tokens from system to user prompt). $0/business/day delta; ai-cost-model unchanged at $1.3957.

**COMMIT.** `fcdb10e`.

## End-of-sprint gates

- Full `tsc --noEmit` on `fcdb10e`: **0** (attempt 1 of the memory-waiting loop; four earlier attempts during P1 were OOM-killed by the shared cgroup).
- Full `vitest run`: first pass **1 red** — `route-input-rule.test.ts` (WALL 11): the two new research routes read `req.json()` without a schema. Fixed with `validateBody()` + passthrough zod schemas (house rule); second pass **557 files / 4,909 tests green**. Committed as a separate P3 fix commit (no interactive rebase available to fold it in).
- Canon rail `--base=main`: pass.

## Environment variables (names only)

New, all optional: `ARIA_SEARCH_PROVIDER`, `ARIA_FETCH_PROVIDER`, `ARIA_SEARCH_ALLOWED_DOMAINS`, `ARIA_SEARCH_BLOCKED_DOMAINS`, `ARIA_SEARCH_DAILY_CAP`, `ARIA_SEARCH_MODEL`, `ARIA_RESEARCH_TASK_CAP_CENTS`.
Existing, used: `ANTHROPIC_API_KEY` (default search), `TAVILY_API_KEY` (kept adapter), `CRON_SECRET` + `NEXT_PUBLIC_APP_URL` (research dispatch, same as the background lane).
