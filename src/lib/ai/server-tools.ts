/**
 * PARITY-RESEARCH P1 — THE ONE PLACE ARIA SENDS A REQUEST THAT CARRIES AN ANTHROPIC *SERVER* TOOL.
 *
 * Web search and web fetch are server tools: Anthropic runs the search/fetch inside the Messages
 * request and hands back `server_tool_use` + `web_search_tool_result` / `web_fetch_tool_result`
 * blocks. The gateway's tool loop (callModel → providers/anthropic.ts) is a CLIENT-tool loop and
 * returns text, not blocks, so it cannot carry these results back to a caller that needs the URLs,
 * titles and citations. This file is the narrow transport for that case, and it lives in a gateway
 * home (src/lib/ai/) on purpose — the BRAIN-0 direct-caller ratchet counts every file outside the
 * two homes that reaches Anthropic, and this must not be one of them.
 *
 * Facts read LIVE on 20 Dec 2026 from platform.claude.com/docs (web-search-tool, web-fetch-tool,
 * about-claude/pricing):
 *   · tool types: web_search_20250305 | _20260209 | _20260318 (adds response_inclusion);
 *                 web_fetch_20250910 | _20260209 | _20260309 (use_cache) | _20260318.
 *   · `allowed_callers` defaults to ["code_execution_20260120"] (dynamic filtering) on 20260209+ and
 *     MUST be ["direct"] for a model without programmatic tool calling, or the API returns 400.
 *     Dynamic filtering also needs Claude 4.6+. Aria's search model is Haiku 4.5 → always "direct".
 *     ("direct" is also the only ZDR-eligible setting.)
 *   · allowed_domains and blocked_domains together → 400. Bare domains, no scheme.
 *   · tool errors come back as HTTP 200 with a `*_tool_result_error` block (error_code).
 *   · usage.server_tool_use.web_search_requests / web_fetch_requests are the billed counts.
 *   · web search: US$10 per 1,000 searches + tokens; a failed search is not billed.
 *     web fetch: tokens only. Code execution is free when a 20260209+ search/fetch tool is present
 *     (not used here).
 * UNVERIFIED (not checked against the Models API, which needs a live key): that
 * claude-haiku-4-5-20251001 reports `capabilities.server_tools.web_search.supported = true`.
 * The docs list web search for "Claude 4 family" models generally; if Haiku 4.5 ever 400s, set
 * ARIA_SEARCH_MODEL=claude-sonnet-4-6.
 *
 * No SDK client here: the installed SDK (0.95.x) has no type for the 20260318 tools. A typed POST
 * with an injectable `fetch` is smaller and lets every test run with no network.
 */

export const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages'
export const ANTHROPIC_VERSION = '2023-06-01'

export const WEB_SEARCH_TOOL_TYPE = 'web_search_20260318' as const
export const WEB_FETCH_TOOL_TYPE = 'web_fetch_20260318' as const

/** Docs, read 20 Dec 2026: US$10 per 1,000 searches → 10,000 micro-dollars per search. */
export const WEB_SEARCH_USD_MICROS_PER_SEARCH = 10_000

export interface ServerToolDomainRules {
  allowedDomains?: readonly string[]
  blockedDomains?: readonly string[]
}

export interface WebSearchToolDef {
  type: typeof WEB_SEARCH_TOOL_TYPE
  name: 'web_search'
  max_uses: number
  allowed_callers: ['direct']
  allowed_domains?: string[]
  blocked_domains?: string[]
  user_location?: { type: 'approximate'; city?: string; region?: string; country?: string; timezone?: string }
}

export interface WebFetchToolDef {
  type: typeof WEB_FETCH_TOOL_TYPE
  name: 'web_fetch'
  max_uses: number
  allowed_callers: ['direct']
  allowed_domains?: string[]
  blocked_domains?: string[]
  citations?: { enabled: boolean }
  max_content_tokens?: number
}

/** Applies at most ONE domain list — the API 400s on both. Allowed wins (it is the narrower rule). */
function domainFields(rules: ServerToolDomainRules): { allowed_domains?: string[]; blocked_domains?: string[] } {
  if (rules.allowedDomains && rules.allowedDomains.length > 0) return { allowed_domains: [...rules.allowedDomains] }
  if (rules.blockedDomains && rules.blockedDomains.length > 0) return { blocked_domains: [...rules.blockedDomains] }
  return {}
}

export function webSearchToolDef(
  rules: ServerToolDomainRules & { maxUses?: number; userLocation?: WebSearchToolDef['user_location'] },
): WebSearchToolDef {
  return {
    type: WEB_SEARCH_TOOL_TYPE,
    name: 'web_search',
    max_uses: Math.max(1, Math.floor(rules.maxUses ?? 1)),
    allowed_callers: ['direct'],
    ...domainFields(rules),
    ...(rules.userLocation ? { user_location: rules.userLocation } : {}),
  }
}

export function webFetchToolDef(rules: ServerToolDomainRules & { maxUses?: number; maxContentTokens?: number }): WebFetchToolDef {
  return {
    type: WEB_FETCH_TOOL_TYPE,
    name: 'web_fetch',
    max_uses: Math.max(1, Math.floor(rules.maxUses ?? 1)),
    allowed_callers: ['direct'],
    ...domainFields(rules),
    citations: { enabled: false },
    ...(rules.maxContentTokens ? { max_content_tokens: Math.floor(rules.maxContentTokens) } : {}),
  }
}

/* ── the response, typed only as far as Aria reads it ─────────────────────────────────────── */

export interface ServerToolUsage {
  input_tokens?: number
  output_tokens?: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
  server_tool_use?: { web_search_requests?: number; web_fetch_requests?: number }
}

export interface ServerToolResponse {
  content: Array<Record<string, unknown>>
  stop_reason?: string | null
  usage?: ServerToolUsage
  model?: string
}

export type ServerToolCallResult =
  | { ok: true; response: ServerToolResponse; latencyMs: number }
  | { ok: false; status: number | null; error: string; latencyMs: number }

export interface ServerToolCallOptions {
  apiKey: string | undefined
  fetchImpl?: typeof fetch
  timeoutMs?: number
  signal?: AbortSignal
}

/**
 * One POST to the Messages API. Never throws: a missing key, a non-2xx, a timeout or an unreadable
 * body all come back as `{ ok:false }` with the reason, so the caller can say so (RULE 7).
 */
export async function callServerToolRequest(
  body: Record<string, unknown>,
  opts: ServerToolCallOptions,
): Promise<ServerToolCallResult> {
  const started = Date.now()
  if (!opts.apiKey) return { ok: false, status: null, error: 'ANTHROPIC_API_KEY is not set', latencyMs: 0 }
  const f = opts.fetchImpl ?? fetch
  try {
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? 45_000)
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout
    const res = await f(ANTHROPIC_MESSAGES_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': opts.apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
      signal,
    })
    const latencyMs = Date.now() - started
    if (!res.ok) {
      let detail = ''
      try { detail = (await res.text()).slice(0, 300) } catch { /* body unreadable — status alone is reported */ }
      return { ok: false, status: res.status, error: 'HTTP ' + res.status + (detail ? ': ' + detail : ''), latencyMs }
    }
    const json = await res.json() as ServerToolResponse
    if (!json || !Array.isArray(json.content)) return { ok: false, status: res.status, error: 'response had no content array', latencyMs }
    return { ok: true, response: json, latencyMs }
  } catch (e) {
    return { ok: false, status: null, error: (e as Error).message || 'request failed', latencyMs: Date.now() - started }
  }
}
