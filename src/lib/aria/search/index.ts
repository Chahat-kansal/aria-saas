/**
 * PARITY-RESEARCH P1 — THE ONE WEB SEARCH / WEB FETCH ENTRY POINT.
 *
 * Every search Aria runs for an owner comes through `runWebSearch`, and every page read through
 * `runWebFetch`. In order, each one:
 *   1 · resolves the provider from env (config.ts) — Anthropic by default, Tavily kept, or "not connected";
 *   2 · checks the business's daily cap BEFORE any paid call (cost-guard.ts's plan limit for
 *       web_search, plus ARIA_SEARCH_DAILY_CAP if set) and, when it is spent, says so in plain words;
 *   3 · runs the call;
 *   4 · writes ONE aria_ai_calls row — role 'search', cost_tag 'search:web' | 'search:fetch',
 *       search_units, and the real cost in cost_usd_micros (NULL when it cannot be known);
 *   5 · counts a billed search against the daily cap (track_aria_spend, kind 'web_search').
 *
 * Everything it touches outside itself is a dependency with a real default, so the tests drive the
 * whole thing with a fake fetch, a fake ledger and a fake cap — no network, no spend.
 */
import { resolveSearchConfig, urlAllowedByDomainRules, type SearchConfig } from './config'
import { anthropicWebFetch, anthropicWebSearch, type WebCitation, type WebResult } from './anthropic'
import { tavilyWebSearch } from './tavily'
import type { WebSearchToolDef } from '@/lib/ai/server-tools'
import type { AiCallRow } from '@/lib/aria/log-ai-call'

export type { WebResult, WebCitation } from './anthropic'

export interface SpendGate {
  /** allowed=false + reason when the business may not run another search today. */
  check(businessId: string): Promise<{ allowed: boolean; reason?: string; searchesToday: number | null }>
  /** Count one billed search (and its cents) against today. */
  track(businessId: string, cents: number): Promise<void>
}

export interface SearchDeps {
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  spend?: SpendGate
  log?: (row: AiCallRow) => Promise<boolean>
  /** PARITY-14+15 P2 — the owner's Web search switch. Default reads agent_settings (capabilities.ts). */
  capabilityOn?: (businessId: string) => Promise<boolean>
}

/**
 * PARITY-14+15 P2 — is web search switched on for this business? An unreadable setting is the
 * default (on — today's behaviour); a thrown import/client error is logged and also the default.
 */
async function webSearchAllowed(businessId: string, deps: SearchDeps): Promise<boolean> {
  try {
    if (deps.capabilityOn) return await deps.capabilityOn(businessId)
    const { capabilityAllowed } = await import('@/lib/aria/capabilities')
    return await capabilityAllowed(businessId, 'web_search')
  } catch (e) {
    console.error('[aria/search] capability check failed — default (on):', (e as Error).message)
    return true
  }
}

export const SEARCH_OFF_TEXT = 'Web search is turned off for this business by the owner (Settings › Aria capabilities). '
  + 'Answer from business data only and say live web information is switched off.'

async function defaultSpend(): Promise<SpendGate> {
  const { checkSpendAllowed, trackSpend, getDailySpend } = await import('@/lib/aria/cost-guard')
  return {
    async check(bid) {
      const [verdict, day] = await Promise.all([checkSpendAllowed(bid, 'web_search', 1), getDailySpend(bid)])
      return { allowed: verdict.allowed, reason: verdict.reason, searchesToday: day.web_searches }
    },
    async track(bid, cents) { await trackSpend(bid, cents, 'web_search') },
  }
}

async function defaultLog(row: AiCallRow): Promise<boolean> {
  const { logAICallSafe } = await import('@/lib/aria/log-ai-call')
  return logAICallSafe(row)
}

/** Sentence the owner and the model both read when the cap is spent. Honest, no workaround offered. */
export function searchLimitText(reason: string | undefined): string {
  return 'Search limit reached for today — ' + (reason ?? 'this business has used its web searches for the day.')
    + ' I can still answer from your own business data; live web information is unavailable until the limit resets.'
}

export const NOT_CONNECTED_TEXT =
  'Web search is not connected (no ANTHROPIC_API_KEY or TAVILY_API_KEY is set, or ARIA_SEARCH_PROVIDER=none). '
  + 'Answer using your business data tools only, and note that live web information is unavailable this session.'

/** What the model reads back from the `web_search` tool. Results keep the Tavily-era shape. */
export type WebSearchToolResult =
  | {
    query: string
    results: WebResult[]
    count: number
    provider: 'anthropic' | 'tavily'
    source: 'web'
    summary?: string
    citations?: WebCitation[]
    note: string
  }
  | { error: string; limit_reached?: true; not_configured?: true; disabled?: true; source: 'web'; query?: string }

export const WEB_RESULT_NOTE =
  'WEB results, not this business\'s own figures. Cite each web fact inline as [Source: Title](URL) using only URLs listed here. '
  + 'Business numbers come only from the business data tools.'

function microsToCents(m: number | null): number | null { return m === null ? null : Math.round(m / 10_000) }

/**
 * GAPS-1 (N6) — search from where the venue is: its suburb or city, state and time zone as the owner entered them in
 * Settings. Never a street address. Nothing entered, or a failed read → Australia, as before.
 */
export async function venueLocation(businessId: string, deps: SearchDeps = {}): Promise<NonNullable<WebSearchToolDef['user_location']>> {
  const au = { type: 'approximate' as const, country: 'AU' }
  if (deps.fetchImpl) return au // injected transport (tests, evals): no database read
  try {
    const { supabaseAdmin } = await import('@/lib/supabase-admin')
    const { data, error } = await supabaseAdmin.from('businesses').select('suburb, city, business_state, timezone, country').eq('id', businessId).maybeSingle()
    if (error || !data) { if (error) console.error('[aria/search] venue location unread:', error.message); return au }
    const t = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : undefined)
    const country = t(data.country) && /^[A-Z]{2}$/.test(String(data.country)) ? String(data.country) : 'AU'
    const city = t(data.suburb) ?? t(data.city), region = t(data.business_state), timezone = t(data.timezone)
    return { ...au, country, ...(city ? { city } : {}), ...(region ? { region } : {}), ...(timezone ? { timezone } : {}) }
  } catch (e) { console.error('[aria/search] venue location unread:', (e as Error).message); return au }
}

export interface RunWebSearchArgs {
  businessId: string
  query: string
  searchDepth?: string
  userLocation?: WebSearchToolDef['user_location']
  /** Overrides cost_tag suffix, e.g. 'search:research' for a research task's searches. */
  costTag?: string
  signal?: AbortSignal
}

export async function runWebSearch(a: RunWebSearchArgs, deps: SearchDeps = {}): Promise<WebSearchToolResult> {
  const env = deps.env ?? process.env
  const cfg: SearchConfig = resolveSearchConfig(env)
  const log = deps.log ?? defaultLog
  const query = String(a.query ?? '').trim().slice(0, 400)
  const costTag = a.costTag ?? 'search:web'
  if (!query) return { error: 'query required', source: 'web' }
  for (const w of cfg.warnings) console.warn('[aria/search] config:', w)

  if (cfg.provider === 'none') return { error: NOT_CONNECTED_TEXT, not_configured: true, source: 'web', query }
  // PARITY-14+15 P2 — the owner's switch, BEFORE the cap and before any paid call. No ledger row: nothing ran.
  if (!(await webSearchAllowed(a.businessId, deps))) return { error: SEARCH_OFF_TEXT, disabled: true, source: 'web', query }

  // 2 · the cap, BEFORE the paid call.
  const spend = deps.spend ?? await defaultSpend()
  const gate = await spend.check(a.businessId)
  let blockedReason: string | undefined
  if (!gate.allowed) blockedReason = gate.reason
  else if (cfg.dailyCapOverride !== null && gate.searchesToday !== null && gate.searchesToday >= cfg.dailyCapOverride) {
    blockedReason = 'the daily limit of ' + cfg.dailyCapOverride + ' web searches is used.'
  }
  if (blockedReason !== undefined) {
    await log({
      business_id: a.businessId, agent_key: 'web_search', role: 'search', provider: cfg.provider,
      model_id: cfg.provider === 'anthropic' ? cfg.model : 'tavily-search', success: false,
      cost_usd_cents: 0, cost_usd_micros: 0, search_units: 0, cost_tag: costTag,
      request_summary: query.slice(0, 120), error_message: 'search limit reached: ' + blockedReason,
    })
    return { error: searchLimitText(blockedReason), limit_reached: true, source: 'web', query }
  }

  // 3 · the call.
  if (cfg.provider === 'tavily') {
    const r = await tavilyWebSearch({ query, searchDepth: a.searchDepth ?? 'basic', apiKey: env.TAVILY_API_KEY, fetchImpl: deps.fetchImpl })
    await log({
      business_id: a.businessId, agent_key: 'web_search', role: 'search', provider: 'tavily', model_id: 'tavily-search',
      latency_ms: r.latencyMs, success: r.ok, cost_usd_cents: null, cost_usd_micros: null,
      search_units: r.ok ? 1 : 0, cost_tag: costTag, request_summary: query.slice(0, 120),
      response_summary: r.ok ? r.results.length + ' results' : null, error_message: r.ok ? null : r.error.slice(0, 300),
    })
    if (!r.ok) {
      if (r.error === 'TAVILY_API_KEY missing') return { error: NOT_CONNECTED_TEXT, not_configured: true, source: 'web', query }
      return { error: 'Web search failed: ' + r.error + '. Use business data tools instead.', source: 'web', query }
    }
    // Cost unknown (plan credits) — the plan cap still counts it, at 0 cents of known spend.
    await spend.track(a.businessId, 0)
    return { query, results: r.results, count: r.results.length, provider: 'tavily', source: 'web', note: WEB_RESULT_NOTE }
  }

  const r = await anthropicWebSearch({
    query, model: cfg.model, apiKey: env.ANTHROPIC_API_KEY,
    allowedDomains: cfg.allowedDomains, blockedDomains: cfg.blockedDomains,
    userLocation: a.userLocation ?? await venueLocation(a.businessId, deps),
    fetchImpl: deps.fetchImpl, signal: a.signal,
  })
  if (!r.ok) {
    await log({
      business_id: a.businessId, agent_key: 'web_search', role: 'search', provider: 'anthropic', model_id: cfg.model,
      latency_ms: r.latencyMs, success: false, cost_usd_cents: null, cost_usd_micros: null, search_units: 0,
      cost_tag: costTag, request_summary: query.slice(0, 120), error_message: r.error.slice(0, 300),
    })
    return { error: 'Web search failed (' + r.error.slice(0, 120) + '). Use business data tools instead, and say live web information was unavailable.', source: 'web', query }
  }
  const p = r.parsed
  await log({
    business_id: a.businessId, agent_key: 'web_search', role: 'search', provider: 'anthropic', model_id: cfg.model,
    input_tokens: p.inputTokens, output_tokens: p.outputTokens, latency_ms: r.latencyMs,
    success: p.toolError === null, cost_usd_micros: r.costMicros, cost_usd_cents: microsToCents(r.costMicros),
    search_units: p.searchesBilled, cost_tag: costTag, request_summary: query.slice(0, 120),
    response_summary: p.results.length + ' results, ' + p.citations.length + ' citations',
    error_message: p.toolError ? 'web_search_tool_result_error: ' + p.toolError : null,
  })
  if (p.searchesBilled > 0) await spend.track(a.businessId, microsToCents(r.costMicros) ?? 0)
  if (p.toolError) {
    return {
      error: p.toolError === 'max_uses_exceeded' || p.toolError === 'too_many_requests'
        ? 'Web search is busy right now (' + p.toolError + '). Answer from business data and say live web information was unavailable.'
        : 'Web search could not run (' + p.toolError + '). Answer from business data and say live web information was unavailable.',
      source: 'web', query,
    }
  }
  return {
    query, results: p.results, count: p.results.length, provider: 'anthropic', source: 'web',
    summary: p.summary || undefined, citations: p.citations.length ? p.citations : undefined, note: WEB_RESULT_NOTE,
  }
}

/* ── fetch ────────────────────────────────────────────────────────────────────────────────── */

export interface RunWebFetchArgs {
  businessId: string
  url: string
  /** main_content → ~4,000 tokens (≥ the 8,000 chars the direct fetch keeps); full_text → 25,000. */
  extract?: string
  costTag?: string
  signal?: AbortSignal
}

/** The `fetch_url` tool's result — the same keys the direct fetch returned, plus where it came from. */
export type WebFetchToolResult = Record<string, unknown>

/**
 * `fetch_url`, routed. `links` / `tables` extraction and ARIA_FETCH_PROVIDER=direct keep the existing
 * direct fetch (passed in, unchanged). Otherwise Anthropic's web_fetch reads the page — it honours
 * robots.txt and refuses private addresses — and the direct fetch is the fallback only when the
 * Anthropic call itself could not run. A domain the configured rules block is refused on BOTH paths.
 */
export async function runFetchTool(
  input: Record<string, unknown>,
  businessId: string,
  direct: (input: Record<string, unknown>) => Promise<unknown>,
  deps: SearchDeps = {},
): Promise<unknown> {
  const env = deps.env ?? process.env
  const cfg = resolveSearchConfig(env)
  const url = String(input.url ?? '')
  const extract = String(input.extract ?? 'main_content')
  if (!url) return { error: 'url required' }
  if (!/^https?:\/\//.test(url)) return { error: 'Invalid URL — must start with https://' }
  // PARITY-14+15 P2 — reading a web page is web access too: the same switch gates it, on every path.
  if (!(await webSearchAllowed(businessId, deps))) return { error: SEARCH_OFF_TEXT, url, disabled: true }
  if (!urlAllowedByDomainRules(url, cfg)) {
    return { error: 'That site is outside the web sources this business allows (ARIA_SEARCH_ALLOWED_DOMAINS / ARIA_SEARCH_BLOCKED_DOMAINS).', url, blocked_by_rules: true }
  }
  if (cfg.fetchProvider === 'direct' || extract === 'links' || extract === 'tables') return direct(input)

  const r = await runWebFetch({ businessId, url, extract, costTag: 'search:fetch' }, deps)
  if (r.kind === 'fallback') return direct(input)
  return r.result
}

export async function runWebFetch(
  a: RunWebFetchArgs,
  deps: SearchDeps = {},
): Promise<{ kind: 'done'; result: WebFetchToolResult } | { kind: 'fallback'; reason: string }> {
  const env = deps.env ?? process.env
  const cfg = resolveSearchConfig(env)
  const log = deps.log ?? defaultLog
  const costTag = a.costTag ?? 'search:fetch'
  if (!env.ANTHROPIC_API_KEY) return { kind: 'fallback', reason: 'ANTHROPIC_API_KEY not set' }
  // PARITY-14+15 P3 sweep — the research runner reads pages through runWebFetch directly (not runFetchTool):
  // the owner's Web search switch gates it too. 'done', not 'fallback': the direct path must not walk around it.
  if (!(await webSearchAllowed(a.businessId, deps))) return { kind: 'done', result: { error: SEARCH_OFF_TEXT, url: a.url, disabled: true } }
  if (!urlAllowedByDomainRules(a.url, cfg)) {
    return { kind: 'done', result: { error: 'That site is outside the web sources this business allows.', url: a.url, blocked_by_rules: true } }
  }
  const full = a.extract === 'full_text'
  const r = await anthropicWebFetch({
    url: a.url, model: cfg.model, apiKey: env.ANTHROPIC_API_KEY,
    allowedDomains: cfg.allowedDomains, blockedDomains: cfg.blockedDomains,
    maxContentTokens: full ? 25_000 : 4_000, fetchImpl: deps.fetchImpl, signal: a.signal,
  })
  if (!r.ok) {
    await log({
      business_id: a.businessId, agent_key: 'web_fetch', role: 'search', provider: 'anthropic', model_id: cfg.model,
      latency_ms: r.latencyMs, success: false, cost_usd_micros: null, cost_usd_cents: null, search_units: 0,
      cost_tag: costTag, request_summary: a.url.slice(0, 120), error_message: r.error.slice(0, 300),
    })
    return { kind: 'fallback', reason: r.error }
  }
  const p = r.parsed
  await log({
    business_id: a.businessId, agent_key: 'web_fetch', role: 'search', provider: 'anthropic', model_id: cfg.model,
    input_tokens: p.inputTokens, output_tokens: p.outputTokens, latency_ms: r.latencyMs,
    success: p.toolError === null, cost_usd_micros: r.costMicros, cost_usd_cents: microsToCents(r.costMicros),
    search_units: 0, cost_tag: costTag, request_summary: a.url.slice(0, 120),
    response_summary: p.text ? p.text.length + ' chars' : (p.mediaType ?? 'no text'),
    error_message: p.toolError ? 'web_fetch_tool_result_error: ' + p.toolError : null,
  })
  if (p.toolError) {
    // Anthropic's own outage → the direct path may still work. A refusal (robots.txt, private
    // address, a blocked domain) is a refusal: the direct path must not walk around it.
    if (p.toolError === 'unavailable' || p.toolError === 'too_many_requests') return { kind: 'fallback', reason: p.toolError }
    if (p.toolError === 'url_not_allowed') return { kind: 'done', result: { error: 'That page cannot be read (the site does not allow it, or it is a private address).', url: a.url, blocked: true } }
    return { kind: 'done', result: { error: 'Could not read the page (' + p.toolError + '). Use web_search with the site name instead.', url: a.url } }
  }
  if (p.text === null) {
    return { kind: 'done', result: { url: p.url ?? a.url, content: null, title: p.title, note: 'The page was fetched but its text is not readable here (' + (p.mediaType ?? 'unknown type') + ').', provider: 'anthropic', source: 'web' } }
  }
  const cleaned = p.text.replace(/\s+/g, ' ').trim()
  const text = full ? cleaned : cleaned.slice(0, 8000)
  return {
    kind: 'done',
    result: {
      url: p.url ?? a.url, title: p.title, content: text, length: cleaned.length, truncated: cleaned.length > text.length,
      retrieved_at: p.retrievedAt, provider: 'anthropic', source: 'web',
    },
  }
}
