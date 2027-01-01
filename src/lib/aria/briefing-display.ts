// MOBILE-CHECK-2 F1 — pure display logic for the Daily Briefing sheet (DailyBriefingModal.tsx).
//
// Found live on 19 Dec 2026 at ~500px wide, real owner account:
//   (b) the sheet re-ran its load — /api/aria/briefing, and possibly the legacy POST with
//       force_refresh:true, an AI call — on every dashboard navigation;
//   (c) the finished brief showed four near-duplicate "verify whether the shop was open / staff
//       present / payment outage" cards, carrying "Win them back" / "Start campaign" buttons, and
//       leaked the internal token "known_unknowns".
// Every decision below is a pure function so it can be tested (vitest cannot render .tsx).
// The server prompts and the briefing API are deliberately NOT changed here — see RUN-MOBILE-CHECK-2.

export type BriefingPriority = 'high' | 'medium' | 'low'
export type BriefingActionType =
  'winback' | 'review_reply' | 'promotion' | 'reorder' | 'campaign' | 'navigate' | 'dismiss'

/** Structural subset of the modal's Recommendation — every field the helpers read or write. */
export interface BriefingRecLike {
  id: string
  priority: BriefingPriority
  title: string
  description: string
  action_label: string
  action_type: BriefingActionType
  action_payload: Record<string, string>
}

const PRIORITY_ORDER: Record<BriefingPriority, number> = { high: 0, medium: 1, low: 2 }

// ── (5) Internal tokens ──────────────────────────────────────────────────────────────────────────

/** Known internal names → owner words. Anything else snake_case is de-underscored. */
const TOKEN_WORDS: Record<string, string> = {
  known_unknowns: "things Aria can't verify",
  business_health: 'business health',
  pos_health: 'POS health',
  available_ground_truth: 'available data',
  diagnostic_facts: 'diagnostic facts',
  insufficient_sample: 'not enough data yet',
}

const SNAKE_RE = /\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/g

/**
 * Replace snake_case / UPPER_SNAKE internal tokens in owner-facing text with plain words.
 * Whitespace-separated chunks that look like URLs, paths or emails are left untouched.
 */
export function humaniseInternalTokens(text: string): string {
  if (!text) return text
  return text.replace(/\S+/g, chunk => {
    if (/:\/\/|[/@]/.test(chunk)) return chunk
    return chunk.replace(SNAKE_RE, tok => {
      const known = TOKEN_WORDS[tok.toLowerCase()]
      if (known) return known
      const spaced = tok.split('_').filter(Boolean).join(' ')
      return tok === tok.toUpperCase() ? spaced.toLowerCase() : spaced
    })
  })
}

// ── (4) Near-duplicate recommendations ───────────────────────────────────────────────────────────

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'by', 'from',
  'is', 'are', 'was', 'were', 'be', 'been', 'it', 'its', 'this', 'that', 'these', 'those', 'as',
  'whether', 'if', 'could', 'would', 'should', 'may', 'might', 'can', 'there', 'any', 'no', 'not',
  'your', 'you', 'we', 'our', 'i', 'aria', 'today', 'yesterday', 'has', 'have', 'had', 'do', 'did',
  'rather', 'than', 'being', 'before', 'after', 'acting', 'also', 'just', 'still', 'so', 'then',
])
/** Words owners read as the same instruction. */
const SYNONYMS: Record<string, string> = {
  confirm: 'verify', check: 'verify', verified: 'verify', confirmed: 'verify', checking: 'verify',
  store: 'shop', venue: 'shop', cafe: 'shop', 'café': 'shop',
  staffed: 'staff', employees: 'staff', team: 'staff',
  sale: 'sales', revenue: 'sales', takings: 'sales',
  outages: 'outage',
}

function stem(w: string): string {
  if (SYNONYMS[w]) return SYNONYMS[w]
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) {
    const s = w.slice(0, -1)
    return SYNONYMS[s] ?? s
  }
  return w
}

export function contentTokens(text: string): Set<string> {
  const out = new Set<string>()
  for (const raw of humaniseInternalTokens(text).toLowerCase().split(/[^a-z0-9é']+/)) {
    const w = raw.replace(/'/g, '')
    if (w.length < 2 || STOPWORDS.has(w)) continue
    out.add(stem(w))
  }
  return out
}

/**
 * Similarity of two recs' title+description, 0..1: the larger of Jaccard and the overlap
 * coefficient (shared / smaller set). Overlap catches "one card restates another in fewer words";
 * it is only trusted when the smaller card has at least 5 content words.
 */
export function recSimilarity(a: { title: string; description: string }, b: { title: string; description: string }): number {
  const A = contentTokens(`${a.title} ${a.description}`)
  const B = contentTokens(`${b.title} ${b.description}`)
  if (A.size === 0 || B.size === 0) return 0
  let inter = 0
  A.forEach(t => { if (B.has(t)) inter++ })
  const jaccard = inter / (A.size + B.size - inter)
  const minSize = Math.min(A.size, B.size)
  const overlap = minSize >= 5 ? inter / minSize : 0
  return Math.max(jaccard, overlap)
}

export const DUPLICATE_THRESHOLD = 0.6

/**
 * Drop near-duplicate recs, keeping the highest-priority one of each cluster (ties: first seen).
 * Returns the survivors in priority order.
 */
export function dedupeRecommendations<T extends BriefingRecLike>(recs: T[], threshold = DUPLICATE_THRESHOLD): T[] {
  const ordered = recs
    .map((r, i) => ({ r, i }))
    .sort((x, y) => (PRIORITY_ORDER[x.r.priority] ?? 3) - (PRIORITY_ORDER[y.r.priority] ?? 3) || x.i - y.i)
    .map(x => x.r)
  const kept: T[] = []
  for (const rec of ordered) {
    if (kept.some(k => recSimilarity(k, rec) >= threshold)) continue
    kept.push(rec)
  }
  return kept
}

// ── (6) Action that fits the card ────────────────────────────────────────────────────────────────

/** Actions that DO something (send, reorder, reply). A fact-finding card must not offer them. */
const DOING_ACTIONS: ReadonlySet<BriefingActionType> = new Set(['winback', 'campaign', 'promotion', 'review_reply', 'reorder'])

const FACT_FINDING_RE = new RegExp([
  String.raw`\bverify\b`,
  String.raw`\b(confirm|check|find out|establish) (whether|if)\b`,
  String.raw`\bwas (the )?(shop|store|venue|business|cafe|café) open\b`,
  String.raw`\bstaff (were |was )?(present|on site|rostered on)\b`,
  String.raw`\b(payment|eftpos|terminal|pos|system) outage\b`,
  String.raw`\bcan(no|')t (be )?verif`,
  String.raw`\bknown[ _]unknowns\b`,
  String.raw`\bthings aria can't verify\b`,
].join('|'), 'i')

export function isFactFindingText(text: string): boolean {
  return FACT_FINDING_RE.test(text)
}

export const VIEW_DETAILS_LABEL = 'View details'

/**
 * A rec whose text is fact-finding ("verify whether the shop was open") but whose action is a
 * doing-action (win-back, campaign…) gets a neutral "View details" that opens Ask Aria on it.
 * Every other rec — including every rec whose doing-action genuinely fits — is returned unchanged.
 */
export function fitActionToRec<T extends BriefingRecLike>(rec: T): T {
  if (!DOING_ACTIONS.has(rec.action_type)) return rec
  if (!isFactFindingText(`${rec.title} ${rec.description}`)) return rec
  return {
    ...rec,
    action_type: 'navigate',
    action_label: VIEW_DETAILS_LABEL,
    action_payload: { href: '/dashboard/ask-aria?q=' + encodeURIComponent(`Tell me more about: ${rec.title}`) },
  }
}

/** The full display pipeline: humanise text → fit action → de-duplicate (priority order). */
export function prepareBriefingRecs<T extends BriefingRecLike>(recs: T[]): T[] {
  const cleaned = recs.map(r => fitActionToRec({
    ...r,
    title: humaniseInternalTokens(r.title),
    description: humaniseInternalTokens(r.description),
  }))
  return dedupeRecommendations(cleaned)
}

// ── (1) Once-per-day auto-open + day cache ───────────────────────────────────────────────────────

export const BRIEFING_CLIENT_TIMEOUT_MS = 25_000

export function localDayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function briefingStorageKeys(businessId: string, day: string) {
  return {
    /** Pre-existing key (not per-business) — kept exactly so earlier dismissals still hold. */
    dismissed: `aria_briefing_dismissed_${day}`,
    autoOpened: `aria_briefing_autoopened_${businessId}_${day}`,
    cache: `aria_briefing_cache_${businessId}_${day}`,
    remindAt: `aria_briefing_remind_at_${businessId}`,
  }
}

export interface BriefingCache<T> { recs: T[]; hasLiveData: boolean }

export function serializeBriefingCache<T>(c: BriefingCache<T>): string {
  return JSON.stringify({ v: 1, recs: c.recs, hasLiveData: c.hasLiveData })
}

/** Returns null for anything that is not a well-formed v1 cache — never throws. */
export function parseBriefingCache<T>(raw: string | null | undefined): BriefingCache<T> | null {
  if (!raw) return null
  try {
    const o = JSON.parse(raw)
    if (!o || o.v !== 1 || !Array.isArray(o.recs) || typeof o.hasLiveData !== 'boolean') return null
    return { recs: o.recs as T[], hasLiveData: o.hasLiveData }
  } catch {
    return null
  }
}

export type BriefingMountDecision =
  | 'skip'        // dismissed today, or already auto-opened today: show nothing, fetch nothing
  | 'show-cache'  // reuse today's cached brief, no network
  | 'load'        // first visit of the day with no cache: fetch once

/**
 * What the sheet does when it mounts WITHOUT the owner asking (the header "Briefing" button
 * bypasses this and always forces a fresh load).
 */
export function decideBriefingMount(s: {
  dismissedToday: boolean
  autoOpenedToday: boolean
  hasCache: boolean
  remindAtMs: number | null
  nowMs: number
}): BriefingMountDecision {
  if (s.dismissedToday) return 'skip'
  if (s.autoOpenedToday) {
    // "Remind in 2 hours" — the one case that may reopen after today's auto-open.
    if (s.remindAtMs !== null && s.remindAtMs <= s.nowMs && s.hasCache) return 'show-cache'
    return 'skip'
  }
  return s.hasCache ? 'show-cache' : 'load'
}

/**
 * TEAM-7 — on the Team pages (the roster is worked on there, and Today is read at a glance) a brief that arrives by itself stays a small pill.
 * CANOPY-MIRROR-1 — the same on Watch the shop, where the card would cover the shop's screen.
 * Asked for, it is the card everywhere; on every other page it opens by itself as before.
 */
export function briefingStaysSmall(pathname: string | null | undefined, asked: boolean): boolean {
  return !asked && /^\/dashboard\/(staff|watch)(\/|$)/.test(pathname ?? '');
}
