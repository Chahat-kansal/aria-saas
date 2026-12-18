// SCAM-QW2 (19 Dec 2026) — link check against Google Web Risk (Lookup API). WATCH-AND-WARN ONLY.
//
// WHY WEB RISK, NOT SAFE BROWSING: Safe Browsing's terms are non-commercial only; Web Risk is the
// commercial product (research report "Scam protection for Aria owners", 19 Dec 2026).
//
// API — read 19 Dec 2026 from docs.cloud.google.com/web-risk/docs/lookup-api (stored copy dated
// 17 Dec 2026): GET https://webrisk.googleapis.com/v1/uris:search?threatTypes=…&uri=<pct-encoded>&key=…
// ONE url per request. A match returns { threat: { threatTypes: [...], expireTime } }; no match
// returns {}. Only MALWARE and SOCIAL_ENGINEERING were confirmed on that page, so only those two
// are requested (an unconfirmed enum value would 400 every call).
//
// HONESTY RULES (GROUNDING-TEETH):
//   • No key (GOOGLE_WEB_RISK_API_KEY unset) → 'not_connected'. NEVER 'safe'.
//   • {} is 'not_listed' — "not on Google's list of known-bad sites", which is not the same as safe:
//     brand-new scam sites are routinely unlisted. The copy says so every time.
//   • Network/HTTP failure → 'error' ("could not check"). Never folded into not_listed.
//
// PRIVACY: the only thing sent to Google is the URL the owner chose to check. Nothing is stored.

export const WEB_RISK_ENDPOINT = 'https://webrisk.googleapis.com/v1/uris:search'
export const WEB_RISK_THREAT_TYPES = ['MALWARE', 'SOCIAL_ENGINEERING'] as const
/** Cap per request so one pasted wall of links cannot run up the bill. */
export const MAX_LINKS_PER_CHECK = 5
const TIMEOUT_MS = 5_000

export type LinkStatus = 'listed_threat' | 'not_listed' | 'not_connected' | 'error' | 'invalid'

export interface LinkCheckResult {
  url: string
  host: string | null
  status: LinkStatus
  threatTypes: string[]
  /** Owner-readable, one line. Never says "safe". */
  note: string
}

const URL_RE = /\b((?:https?:\/\/|www\.)[^\s<>"'()]+|(?:[a-z0-9-]+\.)+(?:com|net|org|info|biz|au|io|co|app|xyz|top|online|site|shop|link|click|live|me|cc|ly|gl|gd|to)(?:\/[^\s<>"'()]*)?)/gi

/** Pull candidate links out of pasted text. De-duplicated, trailing punctuation stripped. */
export function extractUrls(text: string): string[] {
  const out: string[] = []
  for (const m of String(text ?? '').matchAll(URL_RE)) {
    let u = m[1].replace(/[.,;:!?)\]]+$/, '')
    // An email address's domain is not a link the owner would click — skip "name@domain.com".
    const idx = m.index ?? 0
    if (idx > 0 && text[idx - 1] === '@') continue
    if (!/^https?:\/\//i.test(u)) u = 'http://' + u
    if (!out.includes(u)) out.push(u)
  }
  return out
}

export function hostOf(url: string): string | null {
  try { return new URL(url).hostname.toLowerCase().replace(/\.$/, '') || null } catch { return null }
}

const NOTE: Record<LinkStatus, string> = {
  listed_threat: "Google lists this link as dangerous. Don't open it.",
  not_listed: "Not on Google's list of known-bad sites. That is NOT a safety check — new scam sites often aren't listed yet.",
  not_connected: 'Link check not connected (no Google Web Risk key), so this link was not checked.',
  error: 'Could not check this link right now. Treat it as unchecked.',
  invalid: 'This does not look like a working web address.',
}

type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

export interface LinkCheckOptions {
  apiKey?: string | null
  fetchImpl?: FetchLike
}

export function isLinkCheckConnected(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.GOOGLE_WEB_RISK_API_KEY && env.GOOGLE_WEB_RISK_API_KEY.trim())
}

/** Check one URL. Never throws. */
export async function checkLink(url: string, opts: LinkCheckOptions = {}): Promise<LinkCheckResult> {
  const host = hostOf(url)
  const base = { url, host, threatTypes: [] as string[] }
  if (!host) return { ...base, status: 'invalid', note: NOTE.invalid }
  const key = opts.apiKey === undefined ? (process.env.GOOGLE_WEB_RISK_API_KEY ?? '').trim() : (opts.apiKey ?? '').trim()
  if (!key) return { ...base, status: 'not_connected', note: NOTE.not_connected }

  const qs = WEB_RISK_THREAT_TYPES.map(t => `threatTypes=${t}`).join('&')
    + `&uri=${encodeURIComponent(url)}&key=${encodeURIComponent(key)}`
  const f: FetchLike = opts.fetchImpl ?? (fetch as unknown as FetchLike)
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  try {
    const res = await f(`${WEB_RISK_ENDPOINT}?${qs}`, { signal: ctl.signal })
    if (!res.ok) {
      console.error('[link-check] web risk HTTP', res.status)
      return { ...base, status: 'error', note: NOTE.error }
    }
    const body = (await res.json()) as { threat?: { threatTypes?: unknown } } | null
    const types = Array.isArray(body?.threat?.threatTypes) ? (body!.threat!.threatTypes as unknown[]).map(String) : []
    if (body && body.threat) return { ...base, status: 'listed_threat', threatTypes: types, note: NOTE.listed_threat }
    if (body && typeof body === 'object') return { ...base, status: 'not_listed', note: NOTE.not_listed }
    return { ...base, status: 'error', note: NOTE.error }
  } catch (err) {
    console.error('[link-check] web risk failed', err instanceof Error ? err.message : err)
    return { ...base, status: 'error', note: NOTE.error }
  } finally {
    clearTimeout(timer)
  }
}

/** Check up to MAX_LINKS_PER_CHECK links in parallel. */
export async function checkLinks(urls: string[], opts: LinkCheckOptions = {}): Promise<LinkCheckResult[]> {
  return Promise.all(urls.slice(0, MAX_LINKS_PER_CHECK).map(u => checkLink(u, opts)))
}
