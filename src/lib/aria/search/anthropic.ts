/**
 * PARITY-RESEARCH P1 — THE ANTHROPIC ADAPTER: one search (or one fetch) per call, parsed into the
 * same `{ title, url, snippet, published_date }` shape the Tavily tool always returned, so every
 * existing consumer of the `web_search` tool keeps working unchanged (RULE 0).
 *
 * WHY A SMALL MODEL TURN WRAPS EACH SEARCH: Anthropic's search is a SERVER tool — it only runs inside
 * a Messages request. Its result blocks carry url/title/page_age and an `encrypted_content` the
 * caller cannot read, so the only readable text about a page is what the model quotes in a citation
 * (`cited_text`, ≤150 chars each). The adapter therefore asks a cheap model to search ONCE
 * (`max_uses: 1` — exactly one billed search per call, which is what the daily cap counts) and
 * summarise with citations; the citations become each result's snippet.
 *
 * Parsing is a pure function (`parseSearchResponse`) so the whole contract is testable with a
 * recorded response and no network.
 */
import {
  callServerToolRequest,
  webFetchToolDef,
  webSearchToolDef,
  WEB_SEARCH_USD_MICROS_PER_SEARCH,
  type ServerToolResponse,
  type ServerToolUsage,
  type WebSearchToolDef,
} from '@/lib/ai/server-tools'
import { PRICING } from '@/lib/aria/cost'
import { AU_PREFERRED_SOURCES } from './config'

export interface WebResult {
  title: string
  url: string
  snippet: string
  published_date: string | null
}

export interface WebCitation {
  url: string
  title: string
  cited_text: string
}

export interface ParsedSearch {
  results: WebResult[]
  citations: WebCitation[]
  summary: string
  /** error_code from a web_search_tool_result_error block, if the search itself failed. */
  toolError: string | null
  searchesBilled: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

function num(n: unknown): number { return typeof n === 'number' && Number.isFinite(n) ? n : 0 }

export function parseSearchResponse(res: ServerToolResponse): ParsedSearch {
  const results: WebResult[] = []
  const citations: WebCitation[] = []
  const summaryParts: string[] = []
  let toolError: string | null = null
  let okResultBlocks = 0

  for (const block of res.content ?? []) {
    const type = block.type
    if (type === 'web_search_tool_result') {
      const content = block.content as unknown
      if (Array.isArray(content)) {
        okResultBlocks++
        for (const r of content as Array<Record<string, unknown>>) {
          if (r?.type !== 'web_search_result' || typeof r.url !== 'string') continue
          if (results.some(x => x.url === r.url)) continue
          results.push({
            title: typeof r.title === 'string' && r.title.trim() ? r.title : r.url,
            url: r.url,
            snippet: '',
            published_date: typeof r.page_age === 'string' ? r.page_age : null,
          })
        }
      } else if (content && typeof content === 'object' && (content as { type?: unknown }).type === 'web_search_tool_result_error') {
        toolError = String((content as { error_code?: unknown }).error_code ?? 'unavailable')
      }
    } else if (type === 'text' && typeof block.text === 'string') {
      summaryParts.push(block.text)
      const cits = Array.isArray(block.citations) ? block.citations as Array<Record<string, unknown>> : []
      for (const c of cits) {
        if (c?.type !== 'web_search_result_location' || typeof c.url !== 'string') continue
        citations.push({
          url: c.url,
          title: typeof c.title === 'string' ? c.title : c.url,
          cited_text: typeof c.cited_text === 'string' ? c.cited_text : '',
        })
      }
    }
  }

  // Each result's snippet = the text the model actually quoted from that page. A page it did not
  // quote keeps an empty snippet: an honest blank, not an invented summary.
  for (const r of results) {
    const quoted = citations.filter(c => c.url === r.url && c.cited_text).map(c => c.cited_text)
    r.snippet = [...new Set(quoted)].join(' … ').slice(0, 600)
  }

  const usage: ServerToolUsage = res.usage ?? {}
  const billed = usage.server_tool_use?.web_search_requests
  return {
    results: results.slice(0, 8),
    citations,
    summary: summaryParts.join('').trim(),
    toolError,
    // The usage counter is the bill. Without it, count the result blocks that came back without an
    // error (a failed search is not billed — docs, 20 Dec 2026).
    searchesBilled: typeof billed === 'number' ? billed : okResultBlocks,
    inputTokens: num(usage.input_tokens),
    outputTokens: num(usage.output_tokens),
    cacheReadTokens: num(usage.cache_read_input_tokens),
    cacheWriteTokens: num(usage.cache_creation_input_tokens),
  }
}

/**
 * Micro-dollars for one server-tool call: tokens at the model's PRICING rate + US$0.01 per billed
 * search. Null when the model has no rate — unknown is not free (GROUNDING-TEETH).
 * (rate is US$ per million tokens, so tokens × rate = micro-dollars exactly.)
 */
export function serverToolCostMicros(model: string, p: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number; searches?: number }): number | null {
  const rate = PRICING[model]
  if (!rate) return null
  const cacheRead = rate.cache_read_per_m_usd ?? rate.input_per_m_usd * 0.1
  const micros = p.inputTokens * rate.input_per_m_usd
    + p.outputTokens * rate.output_per_m_usd
    + (p.cacheReadTokens ?? 0) * cacheRead
    + (p.cacheWriteTokens ?? 0) * rate.input_per_m_usd * 1.25
    + (p.searches ?? 0) * WEB_SEARCH_USD_MICROS_PER_SEARCH
  return Math.round(micros)
}

export const SEARCH_SYSTEM_PROMPT =
  'You run ONE web search for an assistant that helps an Australian small business (café, restaurant or liquor/retail store). '
  + 'Search once for the query you are given, then write 3–6 short sentences stating the most relevant facts the results contain, '
  + 'each one cited. Prefer Australian and official sources where they answer the question (for example '
  + AU_PREFERRED_SOURCES.join(', ') + '). '
  + 'Write only what the results say: a fact the results do not contain is not written. '
  + 'Include the date a figure applies to when the page gives one.'

export interface AnthropicSearchArgs {
  query: string
  model: string
  apiKey: string | undefined
  allowedDomains: string[]
  blockedDomains: string[]
  userLocation?: WebSearchToolDef['user_location']
  fetchImpl?: typeof fetch
  signal?: AbortSignal
}

export type AnthropicSearchOutcome =
  | { ok: true; parsed: ParsedSearch; latencyMs: number; costMicros: number | null }
  | { ok: false; error: string; status: number | null; latencyMs: number }

export async function anthropicWebSearch(a: AnthropicSearchArgs): Promise<AnthropicSearchOutcome> {
  const body = {
    model: a.model,
    max_tokens: 700,
    system: SEARCH_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: 'Search query: ' + a.query }],
    tools: [webSearchToolDef({ maxUses: 1, allowedDomains: a.allowedDomains, blockedDomains: a.blockedDomains, userLocation: a.userLocation })],
  }
  const r = await callServerToolRequest(body, { apiKey: a.apiKey, fetchImpl: a.fetchImpl, signal: a.signal, timeoutMs: 30_000 })
  if (!r.ok) return { ok: false, error: r.error, status: r.status, latencyMs: r.latencyMs }
  const parsed = parseSearchResponse(r.response)
  return {
    ok: true,
    parsed,
    latencyMs: r.latencyMs,
    costMicros: serverToolCostMicros(a.model, { ...parsed, searches: parsed.searchesBilled }),
  }
}

/* ── web fetch ────────────────────────────────────────────────────────────────────────────── */

export interface ParsedFetch {
  url: string | null
  title: string | null
  text: string | null
  mediaType: string | null
  retrievedAt: string | null
  toolError: string | null
  fetchesMade: number
  inputTokens: number
  outputTokens: number
}

export function parseFetchResponse(res: ServerToolResponse): ParsedFetch {
  const out: ParsedFetch = { url: null, title: null, text: null, mediaType: null, retrievedAt: null, toolError: null, fetchesMade: 0, inputTokens: num(res.usage?.input_tokens), outputTokens: num(res.usage?.output_tokens) }
  for (const block of res.content ?? []) {
    if (block.type !== 'web_fetch_tool_result') continue
    const c = block.content as Record<string, unknown> | undefined
    if (!c) continue
    if (c.type === 'web_fetch_tool_result_error') { out.toolError = String(c.error_code ?? 'unavailable'); continue }
    if (c.type !== 'web_fetch_result') continue
    out.fetchesMade++
    out.url = typeof c.url === 'string' ? c.url : null
    out.retrievedAt = typeof c.retrieved_at === 'string' ? c.retrieved_at : null
    const doc = c.content as Record<string, unknown> | undefined
    out.title = typeof doc?.title === 'string' ? doc.title : null
    const src = doc?.source as Record<string, unknown> | undefined
    out.mediaType = typeof src?.media_type === 'string' ? src.media_type : null
    // Text pages arrive as plain text. A PDF arrives base64 — not text Aria can quote, so it is
    // reported as fetched-without-text rather than decoded into noise.
    if (src?.type === 'text' && typeof src.data === 'string') out.text = src.data
  }
  const billed = res.usage?.server_tool_use?.web_fetch_requests
  if (typeof billed === 'number') out.fetchesMade = billed
  return out
}

export interface AnthropicFetchArgs {
  url: string
  model: string
  apiKey: string | undefined
  allowedDomains: string[]
  blockedDomains: string[]
  maxContentTokens: number
  fetchImpl?: typeof fetch
  signal?: AbortSignal
}

export type AnthropicFetchOutcome =
  | { ok: true; parsed: ParsedFetch; latencyMs: number; costMicros: number | null }
  | { ok: false; error: string; status: number | null; latencyMs: number }

export async function anthropicWebFetch(a: AnthropicFetchArgs): Promise<AnthropicFetchOutcome> {
  // web_fetch only fetches a URL that appeared in a USER message (docs) — so the URL goes there.
  const body = {
    model: a.model,
    max_tokens: 64,
    system: 'Fetch the one URL the user gives with the web_fetch tool, then reply with the single word DONE.',
    messages: [{ role: 'user', content: 'Fetch this page: ' + a.url }],
    tools: [webFetchToolDef({ maxUses: 1, allowedDomains: a.allowedDomains, blockedDomains: a.blockedDomains, maxContentTokens: a.maxContentTokens })],
  }
  const r = await callServerToolRequest(body, { apiKey: a.apiKey, fetchImpl: a.fetchImpl, signal: a.signal, timeoutMs: 30_000 })
  if (!r.ok) return { ok: false, error: r.error, status: r.status, latencyMs: r.latencyMs }
  const parsed = parseFetchResponse(r.response)
  return { ok: true, parsed, latencyMs: r.latencyMs, costMicros: serverToolCostMicros(a.model, parsed) }
}
