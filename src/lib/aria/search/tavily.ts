/**
 * PARITY-RESEARCH P1 — THE TAVILY ADAPTER, KEPT (RULE 0).
 *
 * The request and the result mapping are the ones `executePOSTool('web_search')` in aria-tools.ts
 * used before this sprint, moved here unchanged: same endpoint, same body (api_key, query,
 * search_depth, max_results 5), same 15 s timeout, same 600-char snippet. It runs when
 * ARIA_SEARCH_PROVIDER=tavily, or when only TAVILY_API_KEY is set.
 *
 * Cost: Tavily bills in plan credits whose dollar price depends on the account's plan — not
 * knowable from here, so the ledger records cost as UNKNOWN (null), never 0.
 */
import type { WebResult } from './anthropic'

export type TavilyOutcome =
  | { ok: true; results: WebResult[]; latencyMs: number }
  | { ok: false; error: string; status: number | null; latencyMs: number }

export async function tavilyWebSearch(
  a: { query: string; searchDepth: string; apiKey: string | undefined; fetchImpl?: typeof fetch },
): Promise<TavilyOutcome> {
  const started = Date.now()
  if (!a.apiKey) return { ok: false, error: 'TAVILY_API_KEY missing', status: null, latencyMs: 0 }
  const f = a.fetchImpl ?? fetch
  try {
    const res = await f('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: a.apiKey, query: a.query, search_depth: a.searchDepth, max_results: 5 }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status, status: res.status, latencyMs: Date.now() - started }
    const data = await res.json() as { results?: Array<{ title: string; url: string; content: string; published_date?: string }> }
    const results = (data.results ?? []).slice(0, 5).map(r => ({
      title: r.title,
      url: r.url,
      snippet: (r.content ?? '').slice(0, 600),
      published_date: r.published_date ?? null,
    }))
    return { ok: true, results, latencyMs: Date.now() - started }
  } catch (e) {
    return { ok: false, error: (e as Error).message, status: null, latencyMs: Date.now() - started }
  }
}
