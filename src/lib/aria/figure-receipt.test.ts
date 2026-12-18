import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { formatWindow, inclusiveEnd, formatComputedAt, isReceipt, type FigureReceipt } from './figure-receipt'
import {
  buildProvenance, segmentFigures, answerSurfaceInput, UNTRACED_NO_ANCHORS, UNTRACED_NO_MATCH,
} from './figure-provenance'

/**
 * TRUST-1 — FACT-STAMPED NUMBERS. Every test here exercises the function, never its source text.
 * The renderer test at the bottom renders the real AnswerMarkdown component to HTML.
 */

const money = (window?: string): FigureReceipt => ({
  source: 'pos_sales · status completed · sum of total_amount',
  ...(window ? { window } : {}),
  computedAt: '2026-12-18T22:41:00.000Z', // 9:41 am 19 Dec AEDT
  kind: 'money',
})
const count: FigureReceipt = { source: 'pos_customers · all records for this business', computedAt: '2026-12-18T22:41:00.000Z', kind: 'count' }

describe('TRUST-1 · the window is the venue clock, built from the query bounds', () => {
  it('formats a multi-day window inside one month, in AEDT', () => {
    // 1 Dec 00:00 AEDT = 30 Nov 13:00Z ; 18 Dec 23:59:59 AEDT = 18 Dec 12:59:59Z
    expect(formatWindow('2026-11-30T13:00:00.000Z', '2026-12-18T12:59:59.000Z')).toBe('1–18 Dec 2026 AEDT')
  })
  it('an open-ended window says "so far" — the day is not over', () => {
    expect(formatWindow('2026-12-18T13:00:00.000Z', '2026-12-19T12:59:59.000Z', { toNow: true })).toBe('19 Dec 2026 so far AEDT')
  })
  it('a window across the October daylight-saving change names both clocks', () => {
    expect(formatWindow('2026-09-30T14:00:00.000Z', '2026-10-10T12:59:59.000Z')).toBe('1–10 Oct 2026 AEST→AEDT')
  })
  it('crosses months and years without inventing a shorthand', () => {
    expect(formatWindow('2026-11-28T13:00:00.000Z', '2026-12-05T12:59:59.000Z')).toBe('29 Nov – 5 Dec 2026 AEDT')
    expect(formatWindow('2026-12-28T13:00:00.000Z', '2027-01-03T12:59:59.000Z')).toBe('29 Dec 2026 – 3 Jan 2027 AEDT')
  })
  it('an unparseable bound returns null — never a guessed window', () => {
    expect(formatWindow('not a date', '2026-12-18T12:59:59.000Z')).toBeNull()
  })
  it('inclusiveEnd turns an exclusive lt(next-midnight) bound into the last admitted day', () => {
    // lt(Mon 15 Dec 00:00 AEDT) → the window ends Sun 14 Dec
    expect(formatWindow('2026-12-07T13:00:00.000Z', inclusiveEnd('2026-12-14T13:00:00.000Z'))).toBe('8–14 Dec 2026 AEDT')
  })
  it('computed-at reads as the venue clock, and says so when it is missing', () => {
    const now = new Date('2026-12-19T01:00:00.000Z')
    expect(formatComputedAt('2026-12-18T22:41:00.000Z', now)).toBe('9:41 am today')
    expect(formatComputedAt('2026-12-17T22:41:00.000Z', now)).toBe('9:41 am, 18 Dec')
    expect(formatComputedAt(undefined, now)).toBe('time not recorded')
    expect(formatComputedAt('garbage', now)).toBe('time not recorded')
  })
  it('isReceipt rejects a receipt with no source or an unknown kind', () => {
    expect(isReceipt(money())).toBe(true)
    expect(isReceipt({ ...money(), source: ' ' })).toBe(false)
    expect(isReceipt({ ...money(), kind: 'vibes' })).toBe(false)
    expect(isReceipt(null)).toBe(false)
  })
})

describe('TRUST-1 · buildProvenance carries receipts only with unambiguous anchors', () => {
  it('a build with no receipts keeps the exact pre-TRUST-1 shape', () => {
    const p = buildProvenance([{ value: 954, label: 'Completed sales, today.' }])
    expect(p).toEqual({ anchors: [954], anchorLabels: { '954': 'Completed sales, today.' } })
  })
  it('a receipt travels keyed like its label', () => {
    const r = money('19 Dec 2026 so far AEDT')
    const p = buildProvenance([{ value: 954, label: 'Completed sales, today.', receipt: r }])
    expect(p.receipts).toEqual({ '954': r })
  })
  it('an ambiguous value loses its receipt along with its label', () => {
    const p = buildProvenance([
      { value: 0, label: 'Completed sales, today.', receipt: money() },
      { value: 0, label: 'Customers on record.', receipt: count },
    ])
    expect(p.anchors).toEqual([])
    expect(p.receipts).toBeUndefined()
  })
})

describe('TRUST-1 · segmentFigures — receipts, the untraced flag, and counts', () => {
  const prov = buildProvenance([
    { value: 954, label: 'Completed sales, today.', receipt: money('19 Dec 2026 so far AEDT') },
    { value: 31, label: 'Customers on record.', receipt: count },
  ])

  it('a verified figure carries its receipt', () => {
    const fig = segmentFigures('Took $954.00 today.', prov).find(s => s.kind === 'figure')!
    expect(fig.tier).toBe('verified')
    expect(fig.receipt?.window).toBe('19 Dec 2026 so far AEDT')
    expect(fig.receipt?.source).toMatch(/pos_sales/)
  })

  it('DEFAULT is unchanged: unbacked figures stay plain for every caller that did not opt in', () => {
    const segs = segmentFigures('Revenue was $9,999 and margin 61%.', prov)
    expect(segs.filter(s => s.kind === 'figure').every(s => s.tier === 'plain')).toBe(true)
    expect(segmentFigures('Revenue was $9,999.', {}).find(s => s.kind === 'figure')?.tier).toBe('plain')
  })

  it('opted in: a $ figure matching nothing computed is untraced, with the reason', () => {
    const fig = segmentFigures('Revenue was $9,999.', { ...prov, markUntraced: true }).find(s => s.kind === 'figure')!
    expect(fig.tier).toBe('untraced')
    expect(fig.reason).toBe(UNTRACED_NO_MATCH)
    expect(fig.source).toBeUndefined()
  })

  it('opted in: with NO anchors at all, $ and % are untraced with the no-anchors reason', () => {
    const figs = segmentFigures('Revenue $1,200, margin 40%.', { markUntraced: true }).filter(s => s.kind === 'figure')
    expect(figs).toHaveLength(2)
    expect(figs.every(f => f.tier === 'untraced' && f.reason === UNTRACED_NO_ANCHORS)).toBe(true)
  })

  it('a dollar figure is never vouched for by a COUNT receipt of the same value', () => {
    const fig = segmentFigures('Spend $31.', { ...prov, markUntraced: true }).find(s => s.kind === 'figure')!
    expect(fig.tier).toBe('untraced')
  })

  it('counts are matched only against count receipts, exactly', () => {
    const segs = segmentFigures('You have 31 customers and sold 954 items.', { ...prov, matchCounts: true, markUntraced: true })
    const figs = segs.filter(s => s.kind === 'figure')
    const c31 = figs.find(f => f.text === '31')!
    const c954 = figs.find(f => f.text === '954')!
    expect(c31.tier).toBe('verified')
    expect(c31.source).toBe('Customers on record.')
    // 954 is a MONEY anchor — it cannot vouch for "954 items", and an unbacked count is not flagged.
    expect(c954.tier).toBe('plain')
  })

  it('counts are not recognised unless asked, and decimals/dates do not become counts', () => {
    expect(segmentFigures('You have 31 customers.', prov).some(s => s.kind === 'figure')).toBe(false)
    const segs = segmentFigures('On 18 Dec, 1.5 items average; 2026 was busy.', { ...prov, matchCounts: true })
    expect(segs.filter(s => s.kind === 'figure').map(s => s.text)).toEqual([])
  })

  it('reassembles the original text exactly with counts on', () => {
    const src = 'Took $954.00 from 31 customers, up 12% — 1,204 orders.'
    expect(segmentFigures(src, { ...prov, matchCounts: true, markUntraced: true }).map(s => s.text).join('')).toBe(src)
  })
})

describe('TRUST-1 · anchors.ts writes receipts from the snapshot it actually ran', () => {
  it('every loaded figure has a receipt; revenue windows come from window_start/window_end', async () => {
    vi.resetModules()
    vi.doMock('@/lib/aria/revenue-snapshot', () => ({
      getRevenueSnapshot: async () => ({
        revenue: 120, transaction_count: 3, computed_at: '2026-12-18T22:41:00.000Z',
        window_start: '2026-12-18T13:00:00.000Z', window_end: '2026-12-19T12:59:59.000Z',
      }),
      getRevenueForRange: async (_b: string, s: string) => ({
        revenue: s.endsWith('-07') ? 800 : 500, transaction_count: 9, computed_at: '2026-12-18T22:41:00.000Z',
        window_start: s === '2026-12-07' ? '2026-12-06T13:00:00.000Z' : '2026-12-13T13:00:00.000Z',
        window_end: s === '2026-12-07' ? '2026-12-13T12:59:59.000Z' : '2026-12-19T12:59:59.000Z',
      }),
    }))
    vi.doMock('@/lib/date-au', () => ({
      todayAEST: () => '2026-12-19',
      startOfWeekAEST: () => new Date('2026-12-14T00:00:00.000Z'),
      addDaysYmd: (ymd: string, d: number) => {
        const t = new Date(ymd + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10)
      },
    }))
    vi.doMock('@/lib/supabase-admin', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b: any = {}
      for (const m of ['select', 'eq']) b[m] = () => b
      b.maybeSingle = async () => ({ data: { weekly_revenue_target: 2000 }, error: null })
      b.then = (res: (v: unknown) => void) => res({ count: 31, error: null })
      return { supabaseAdmin: { from: () => b } }
    })
    const { loadAnchorSet } = await import('./ask/pipeline/anchors')
    const set = await loadAnchorSet('biz')
    expect(set.figures.length).toBe(6)
    for (const f of set.figures) expect(isReceipt(f.receipt), f.label).toBe(true)
    const today = set.figures.find(f => f.label === 'Completed sales, today.')!
    expect(today.receipt?.window).toBe('19 Dec 2026 so far AEDT')
    const last = set.figures.find(f => f.label === 'Completed sales, last week.')!
    expect(last.receipt?.window).toBe('7–13 Dec 2026 AEDT')
    expect(set.figures.find(f => f.label === 'Customers on record.')!.receipt?.kind).toBe('count')

    const { provenanceOf } = await import('./ask/pipeline/turn-persistence')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = provenanceOf({ kind: 'none', anchorSet: set } as any)!
    expect(p.receipts?.['120']?.window).toBe('19 Dec 2026 so far AEDT')
    for (const m of ['@/lib/aria/revenue-snapshot', '@/lib/date-au', '@/lib/supabase-admin']) vi.doUnmock(m)
    vi.resetModules()
  })
})

describe('TRUST-1 · the answer surface input', () => {
  const prov = buildProvenance([{ value: 954, label: 'Completed sales, today.', receipt: money('19 Dec 2026 so far AEDT') }])

  it('a settled answer flags unbacked figures untraced and matches counts', () => {
    const segs = segmentFigures('Took $954 against $5,000 forecast.', answerSurfaceInput(prov, false))
    expect(segs.filter(s => s.kind === 'figure').map(s => s.tier)).toEqual(['verified', 'untraced'])
  })

  it('while STREAMING nothing is flagged untraced — provenance has not arrived yet', () => {
    const segs = segmentFigures('Took $5,000 today.', answerSurfaceInput(undefined, true))
    expect(segs.find(s => s.kind === 'figure')?.tier).toBe('plain')
  })

  it('the renderer routes its provenance through answerSurfaceInput', () => {
    const src = readFileSync(resolve(__dirname, '../../components/ask-aria-ax/AnswerMarkdown.tsx'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(src).toMatch(/answerSurfaceInput\(provenance, Boolean\(streaming\)\)/)
    expect(src).toMatch(/useFigureWrapper\(effective,/)
    expect(src).toMatch(/<b>Not traced<\/b> · \{seg\.reason\}/)
    expect(src).toMatch(/formatComputedAt\(r\.computedAt\)/)
  })
})
