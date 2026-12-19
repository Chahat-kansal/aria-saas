import { describe, it, expect } from 'vitest'
import {
  humaniseInternalTokens, dedupeRecommendations, recSimilarity, fitActionToRec, isFactFindingText,
  prepareBriefingRecs, decideBriefingMount, parseBriefingCache, serializeBriefingCache,
  briefingStorageKeys, localDayKey, VIEW_DETAILS_LABEL, DUPLICATE_THRESHOLD, type BriefingRecLike,
} from './briefing-display'

function rec(p: Partial<BriefingRecLike> & { id: string; title: string; description: string }): BriefingRecLike {
  return { priority: 'medium', action_label: 'View dashboard', action_type: 'navigate', action_payload: {}, ...p }
}

// The four cards seen live on 19 Dec 2026 (paraphrased shape: same ask, different words/actions).
const LIVE_VERIFY_CARDS: BriefingRecLike[] = [
  rec({ id: 'consensus-0', priority: 'high', title: 'Verify whether the shop was open',
    description: 'Verify whether the shop was open yesterday — zero sales recorded could mean it was closed, staff were absent or there was a payment outage.' }),
  rec({ id: 'context-1', priority: 'medium', title: 'Confirm whether staff were present', action_type: 'winback', action_label: 'Win them back',
    description: 'Confirm whether staff were present and the shop was open; no sales could reflect a payment outage rather than lost customers.' }),
  rec({ id: 'strategy-2', priority: 'medium', title: 'Check if the store was open', action_type: 'campaign', action_label: 'Start campaign',
    description: 'Check if the store was open and staffed yesterday, or whether a payment outage stopped sales being recorded.' }),
  rec({ id: 'brief-3', priority: 'low', title: 'Zero sales: shop open, staff, payment outage?',
    description: 'Before acting, verify the shop was open, staff were present and there was no payment outage — known_unknowns lists these.' }),
]

describe('humaniseInternalTokens', () => {
  it('replaces the leaked known_unknowns token with owner words', () => {
    const out = humaniseInternalTokens('See known_unknowns for details.')
    expect(out).toBe("See things Aria can't verify for details.")
    expect(out).not.toMatch(/_/)
  })
  it('de-underscores unknown snake_case and UPPER_SNAKE tokens', () => {
    expect(humaniseInternalTokens('pos_health is INSUFFICIENT_SAMPLE; foo_bar_baz too'))
      .toBe('POS health is not enough data yet; foo bar baz too')
    expect(humaniseInternalTokens('status RATE_LIMITED now')).toBe('status rate limited now')
  })
  it('leaves URLs, paths, emails and plain words alone', () => {
    const t = 'Open https://x.com/a_b or /dashboard/import_data or me_1@x.com — normal words.'
    expect(humaniseInternalTokens(t)).toBe(t)
  })
  it('is idempotent and tolerates empty input', () => {
    const once = humaniseInternalTokens('known_unknowns and pos_health')
    expect(humaniseInternalTokens(once)).toBe(once)
    expect(humaniseInternalTokens('')).toBe('')
  })
})

describe('dedupeRecommendations', () => {
  it('collapses the four live near-duplicate verify cards to one, keeping the highest priority', () => {
    const out = dedupeRecommendations(LIVE_VERIFY_CARDS)
    expect(out.map(r => r.id)).toEqual(['consensus-0'])
  })
  it('keeps the highest priority even when it arrives last', () => {
    const reordered = [LIVE_VERIFY_CARDS[3], LIVE_VERIFY_CARDS[1], { ...LIVE_VERIFY_CARDS[2], priority: 'high' as const }]
    expect(dedupeRecommendations(reordered).map(r => r.id)).toEqual(['strategy-2'])
  })
  it('keeps genuinely different recs, in priority order', () => {
    const recs = [
      rec({ id: 'stock', priority: 'low', title: 'Oat milk is running low', description: 'Oat milk has 2 cartons left against a par of 12; reorder from your supplier before Monday.' }),
      rec({ id: 'cust', priority: 'high', title: '12 regulars have lapsed', description: 'Twelve loyalty members have not visited in 30 days; a win-back offer usually brings some back.' }),
      LIVE_VERIFY_CARDS[0],
      rec({ id: 'rev', priority: 'medium', title: 'Google rating dipped', description: 'Two new 3-star reviews mention slow service at lunch; replying publicly helps.' }),
    ]
    expect(dedupeRecommendations(recs).map(r => r.id)).toEqual(['cust', 'consensus-0', 'rev', 'stock'])
  })
  it('similarity is high for the live duplicates and low for unrelated cards', () => {
    expect(recSimilarity(LIVE_VERIFY_CARDS[0], LIVE_VERIFY_CARDS[1])).toBeGreaterThanOrEqual(DUPLICATE_THRESHOLD)
    const unrelated = rec({ id: 'x', title: 'Oat milk is running low', description: 'Oat milk has 2 cartons left; reorder before Monday.' })
    expect(recSimilarity(LIVE_VERIFY_CARDS[0], unrelated)).toBeLessThan(0.2)
  })
  it('does not merge two different sales cards that share vocabulary', () => {
    const a = rec({ id: 'a', title: 'Tuesday sales down 18%', description: 'Sales were 18% below your usual Tuesday; the lunch roster had one fewer barista.' })
    const b = rec({ id: 'b', title: 'Weekend sales up 12%', description: 'Weekend sales rose 12% since the new brunch menu launched; keep it running.' })
    expect(dedupeRecommendations([a, b]).map(r => r.id)).toEqual(['a', 'b'])
  })
  it('returns [] for []', () => { expect(dedupeRecommendations([])).toEqual([]) })
})

describe('fitActionToRec', () => {
  it('swaps a win-back / campaign button on a fact-finding card for a neutral View details', () => {
    for (const r of [LIVE_VERIFY_CARDS[1], LIVE_VERIFY_CARDS[2]]) {
      const out = fitActionToRec(r)
      expect(out.action_type).toBe('navigate')
      expect(out.action_label).toBe(VIEW_DETAILS_LABEL)
      expect(out.action_payload.href).toMatch(/^\/dashboard\/ask-aria\?q=/)
    }
  })
  it('keeps every genuine doing-action unchanged', () => {
    const winback = rec({ id: 'w', action_type: 'winback', action_label: 'Win them back', action_payload: { href: '/dashboard/winback' },
      title: '12 regulars have lapsed', description: 'Twelve loyalty members have not visited in 30 days.' })
    const reorder = rec({ id: 'r', action_type: 'reorder', action_label: 'Reorder now', action_payload: { href: '/pos/products?filter=low_stock' },
      title: 'Oat milk low', description: '2 cartons left; reorder before Monday.' })
    expect(fitActionToRec(winback)).toBe(winback)
    expect(fitActionToRec(reorder)).toBe(reorder)
  })
  it('never touches navigate/dismiss recs, even with verify text', () => {
    const nav = LIVE_VERIFY_CARDS[0]
    expect(fitActionToRec(nav)).toBe(nav)
  })
  it('recognises fact-finding text', () => {
    expect(isFactFindingText('Check whether the EFTPOS terminal had an outage')).toBe(true)
    expect(isFactFindingText('Send a 10% offer to lapsed regulars')).toBe(false)
  })
})

describe('prepareBriefingRecs', () => {
  it('turns the live brief into one clean card with no leaked tokens and no mismatched button', () => {
    const out = prepareBriefingRecs(LIVE_VERIFY_CARDS)
    expect(out).toHaveLength(1)
    for (const r of out) {
      expect(`${r.title} ${r.description}`).not.toMatch(/[a-z]_[a-z]/i)
      expect(['winback', 'campaign']).not.toContain(r.action_type)
    }
    expect(prepareBriefingRecs(LIVE_VERIFY_CARDS.slice(3))[0].description).toContain("things Aria can't verify")
  })
})

describe('decideBriefingMount', () => {
  const base = { dismissedToday: false, autoOpenedToday: false, hasCache: false, remindAtMs: null, nowMs: 1_000 }
  it('loads once on the first visit of the day', () => {
    expect(decideBriefingMount(base)).toBe('load')
  })
  it('does NOT re-load or re-open on later navigations the same day', () => {
    expect(decideBriefingMount({ ...base, autoOpenedToday: true, hasCache: true })).toBe('skip')
    expect(decideBriefingMount({ ...base, autoOpenedToday: true, hasCache: false })).toBe('skip')
  })
  it('reuses the cache (no network) when present but not yet shown', () => {
    expect(decideBriefingMount({ ...base, hasCache: true })).toBe('show-cache')
  })
  it('respects dismiss-for-today above everything', () => {
    expect(decideBriefingMount({ ...base, dismissedToday: true, hasCache: true })).toBe('skip')
  })
  it('honours "Remind in 2 hours" only once the time has passed, from cache', () => {
    const shown = { ...base, autoOpenedToday: true, hasCache: true }
    expect(decideBriefingMount({ ...shown, remindAtMs: 2_000 })).toBe('skip')
    expect(decideBriefingMount({ ...shown, remindAtMs: 500 })).toBe('show-cache')
  })
})

describe('briefing cache + keys', () => {
  it('round-trips and rejects junk without throwing', () => {
    const raw = serializeBriefingCache({ recs: [LIVE_VERIFY_CARDS[0]], hasLiveData: true })
    expect(parseBriefingCache<BriefingRecLike>(raw)?.recs[0].id).toBe('consensus-0')
    expect(parseBriefingCache('{not json')).toBeNull()
    expect(parseBriefingCache(JSON.stringify({ v: 2, recs: [], hasLiveData: true }))).toBeNull()
    expect(parseBriefingCache(null)).toBeNull()
  })
  it('keys are per business and per local day; dismissed key is the pre-existing one', () => {
    const k = briefingStorageKeys('biz-1', '2026-12-19')
    expect(k.dismissed).toBe('aria_briefing_dismissed_2026-12-19')
    expect(k.cache).toContain('biz-1')
    expect(k.autoOpened).toContain('2026-12-19')
    expect(localDayKey(new Date(2026, 11, 19, 23, 59))).toBe('2026-12-19')
  })
})
