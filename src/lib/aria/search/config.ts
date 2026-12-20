/**
 * PARITY-RESEARCH P1 — WHICH WEB SEARCH ARIA USES, DECIDED BY ENV ALONE.
 *
 * The founder approved Anthropic's web search (US$10 per 1,000 searches) as the default on 20 Dec
 * 2026, and asked for paid services to be built so he "just needs to connect the account". So:
 *
 *   ARIA_SEARCH_PROVIDER = anthropic | tavily | none      (optional — explicit choice)
 *     unset → anthropic when ANTHROPIC_API_KEY is set (it already is: every Ask answer uses it),
 *             else tavily when TAVILY_API_KEY is set, else none (search says it is not connected).
 *   ARIA_FETCH_PROVIDER  = anthropic | direct              (optional; default anthropic when keyed)
 *   ARIA_SEARCH_ALLOWED_DOMAINS / ARIA_SEARCH_BLOCKED_DOMAINS   comma lists of bare domains
 *   ARIA_SEARCH_DAILY_CAP        an extra per-business ceiling on searches per UTC day (≥1)
 *   ARIA_SEARCH_MODEL            the model that runs the search turn (default Haiku 4.5)
 *
 * Tavily is KEPT (RULE 0): it was the only search Ask had, and a business with a Tavily key keeps
 * working exactly as before when ARIA_SEARCH_PROVIDER=tavily.
 */

export type SearchProviderId = 'anthropic' | 'tavily' | 'none'
export type FetchProviderId = 'anthropic' | 'direct'

export const DEFAULT_SEARCH_MODEL = 'claude-haiku-4-5-20251001'
/** Models a search turn may run on — the RULE 8 list. Anything else falls back to the default. */
const SEARCH_MODELS = new Set(['claude-haiku-4-5-20251001', 'claude-sonnet-4-6', 'claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'])

/**
 * Australian sources the brief names (Fair Work, ATO, state liquor regulators). Used as a HINT in the
 * search prompt, never as an allow-list by default — an allow-list would stop "competitor menus" and
 * "supplier prices" from finding anything at all.
 */
export const AU_PREFERRED_SOURCES = ['fairwork.gov.au', 'ato.gov.au', 'business.gov.au', 'liquor.vic.gov.au', 'liquorandgaming.nsw.gov.au', 'bom.gov.au'] as const

export interface SearchConfig {
  provider: SearchProviderId
  fetchProvider: FetchProviderId
  allowedDomains: string[]
  blockedDomains: string[]
  /** null → no extra ceiling beyond the plan's own daily web_search limit (cost-guard.ts). */
  dailyCapOverride: number | null
  model: string
  /** Set when the env asked for something it cannot have — reported, never silently ignored. */
  warnings: string[]
}

type Env = Record<string, string | undefined>

/** "https://www.Example.com/path/" → "www.example.com/path". Empty / junk entries are dropped. */
export function normaliseDomain(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '')
  if (!s || /\s/.test(s) || !/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/.test(s)) return null
  return s
}

export function parseDomainList(raw: string | undefined): string[] {
  if (!raw) return []
  const out: string[] = []
  for (const part of raw.split(',')) {
    const d = normaliseDomain(part)
    if (d && !out.includes(d)) out.push(d)
  }
  return out
}

export function resolveSearchConfig(env: Env = process.env): SearchConfig {
  const warnings: string[] = []
  const hasAnthropic = !!env.ANTHROPIC_API_KEY
  const hasTavily = !!env.TAVILY_API_KEY

  const asked = (env.ARIA_SEARCH_PROVIDER ?? '').trim().toLowerCase()
  let provider: SearchProviderId
  if (asked === 'anthropic' || asked === 'tavily' || asked === 'none') provider = asked
  else {
    if (asked) warnings.push('ARIA_SEARCH_PROVIDER="' + asked + '" is not anthropic|tavily|none — using the default')
    provider = hasAnthropic ? 'anthropic' : hasTavily ? 'tavily' : 'none'
  }

  const askedFetch = (env.ARIA_FETCH_PROVIDER ?? '').trim().toLowerCase()
  let fetchProvider: FetchProviderId
  if (askedFetch === 'anthropic' || askedFetch === 'direct') fetchProvider = askedFetch
  else {
    if (askedFetch) warnings.push('ARIA_FETCH_PROVIDER="' + askedFetch + '" is not anthropic|direct — using the default')
    fetchProvider = hasAnthropic ? 'anthropic' : 'direct'
  }

  const allowedDomains = parseDomainList(env.ARIA_SEARCH_ALLOWED_DOMAINS)
  let blockedDomains = parseDomainList(env.ARIA_SEARCH_BLOCKED_DOMAINS)
  if (allowedDomains.length > 0 && blockedDomains.length > 0) {
    // The API returns 400 for both. The allow-list is the narrower promise, so it wins.
    warnings.push('Both ARIA_SEARCH_ALLOWED_DOMAINS and ARIA_SEARCH_BLOCKED_DOMAINS are set — the API accepts one; using the allow-list')
    blockedDomains = []
  }

  let dailyCapOverride: number | null = null
  if (env.ARIA_SEARCH_DAILY_CAP) {
    const n = Math.floor(Number(env.ARIA_SEARCH_DAILY_CAP))
    if (Number.isFinite(n) && n >= 0) dailyCapOverride = n
    else warnings.push('ARIA_SEARCH_DAILY_CAP="' + env.ARIA_SEARCH_DAILY_CAP + '" is not a whole number — ignored')
  }

  const askedModel = (env.ARIA_SEARCH_MODEL ?? '').trim()
  let model = DEFAULT_SEARCH_MODEL
  if (askedModel) {
    if (SEARCH_MODELS.has(askedModel)) model = askedModel
    else warnings.push('ARIA_SEARCH_MODEL="' + askedModel + '" is not an allowed model id — using ' + DEFAULT_SEARCH_MODEL)
  }

  return { provider, fetchProvider, allowedDomains, blockedDomains, dailyCapOverride, model, warnings }
}

/** True when a URL's host is allowed by the configured lists (used before a DIRECT fetch, too). */
export function urlAllowedByDomainRules(url: string, cfg: Pick<SearchConfig, 'allowedDomains' | 'blockedDomains'>): boolean {
  let host: string
  let path: string
  try { const u = new URL(url); host = u.hostname.toLowerCase(); path = u.pathname } catch { return false }
  const matches = (rule: string) => {
    const [rHost, ...rest] = rule.split('/')
    const rPath = rest.length ? '/' + rest.join('/') : ''
    const hostOk = host === rHost || host.endsWith('.' + rHost)
    return hostOk && (!rPath || path.startsWith(rPath))
  }
  if (cfg.allowedDomains.length > 0) return cfg.allowedDomains.some(matches)
  if (cfg.blockedDomains.length > 0) return !cfg.blockedDomains.some(matches)
  return true
}
