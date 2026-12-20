import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => { throw new Error('no db in this test') } } }))

const { summariseBasSales } = await import('@/lib/bas/sales-totals')
const { basQuarterFor, nextWeekStart, shiftWallForward, draftReviewReply } = await import('./runners')
const { findJobSkill, slashOf, JOB_SKILLS, jobSkillCard } = await import('./registry')
const { isSkillInvocation } = await import('./invoke')

describe('PARITY-10 P1 · the BAS totals moved out of the export route are the same totals', () => {
  it('splits GST / WET / GST-free from the stored breakdown and discloses no-breakdown sales', () => {
    const t = summariseBasSales([
      { total_amount: 110, subtotal: 100, tax_amount: 10, tax_breakdown: [{ code: 'GST', tax_amount: 10 }] },
      { total_amount: 50, subtotal: 50, tax_amount: 0, tax_breakdown: [{ code: 'GST_FREE', taxable_amount: 50 }] },
      { total_amount: 33, subtotal: 30, tax_amount: 3, tax_breakdown: [] },
      { total_amount: 129, subtotal: 100, tax_amount: 29, tax_breakdown: [{ code: 'WET', tax_amount: 29 }] },
    ])
    expect(t).toEqual({
      sales_count: 4, total_sales: 322, total_gst_collected: 13, total_wet_collected: 29, total_lct_collected: 0,
      // ⚠️ FOUND, NOT FIXED (moved byte-identical from bas-export): a sale whose breakdown is ALL GST-free
      // is counted twice in G3 — once by taxable_amount, again by subtotal — so $50 reads as $100. The
      // fix changes a figure the BAS screen shows; recorded in docs/aria/RUN-PARITY-10.md for its own sprint.
      total_other_tax: 0, gst_free_sales: 100, bas_g1: 322, bas_1a: 42, bas_g3: 100,
      no_breakdown_sales_count: 1, no_breakdown_sales_value: 3,
    })
  })
  it('the export route returns period + exactly these fields, in this order (its JSON shape is unchanged)', async () => {
    const { readFileSync } = await import('node:fs')
    const route = readFileSync('src/app/api/pos/bas-export/route.ts', 'utf8')
    expect(route).toMatch(/period: \{ starts_at: startsAt, ends_at: endsAt \},\s*\.\.\.summariseBasSales\(sales \?\? \[\]\)/)
    expect(Object.keys(summariseBasSales([]))).toEqual(['sales_count', 'total_sales', 'total_gst_collected', 'total_wet_collected', 'total_lct_collected', 'total_other_tax', 'gst_free_sales', 'bas_g1', 'bas_1a', 'bas_g3', 'no_breakdown_sales_count', 'no_breakdown_sales_value'])
  })
})

describe('PARITY-10 P1 · which BAS quarter is being prepared', () => {
  it('the last quarter while its lodgement is still due', () => {
    expect(basQuarterFor('2026-10-15')).toMatchObject({ label: 'Q1 FY2027', start: '2026-07-01', end: '2026-09-30', due: '2026-10-28', complete: true })
  })
  it('the current quarter so far once the last one\'s due date has passed', () => {
    expect(basQuarterFor('2026-12-21')).toMatchObject({ label: 'Q2 FY2027', start: '2026-10-01', end: '2026-12-21', complete: false })
  })
})

describe('PARITY-10 P1 · the roster rolls forward on the venue\'s wall clock', () => {
  it('next week starts on the coming Monday (never today)', () => {
    expect(nextWeekStart('2026-12-21')).toBe('2026-12-28') // a Monday → the NEXT Monday
    expect(nextWeekStart('2026-12-20')).toBe('2026-12-21') // Sunday → tomorrow
    expect(nextWeekStart('2026-12-23')).toBe('2026-12-28')
  })
  it('keeps 9:00 at 9:00 across a daylight-saving change (Melbourne, 5 Apr 2027)', () => {
    // 9:00 AEDT Mon 29 Mar 2027 = 22:00Z; a week later DST has ended, so 9:00 AEST = 23:00Z.
    expect(shiftWallForward('2027-03-28T22:00:00.000Z', 7, 'Australia/Melbourne')).toBe('2027-04-04T23:00:00.000Z')
  })
})

describe('PARITY-10 P1 · review reply drafts', () => {
  it('thanks a 5-star, apologises to a 1-star, and promises nothing', () => {
    expect(draftReviewReply({ reviewer_name: 'Mia Chen', rating: 5, comment: 'great' }, 'Wattle Lane')).toMatch(/^Hi Mia, thank you so much for the 5-star review .* Wattle Lane/)
    const low = draftReviewReply({ reviewer_name: null, rating: 1, comment: 'cold coffee' }, 'Wattle Lane')
    expect(low).toMatch(/^Hi there, we're sorry/)
    expect(low).not.toMatch(/refund|discount|free|voucher|\$/i)
  })
})

describe('PARITY-10 P1 · invoking a skill', () => {
  it('a known slash (or alias) finds its skill; a slash inside a sentence never does', () => {
    expect(findJobSkill(slashOf('/bas'))?.id).toBe('bas')
    expect(findJobSkill(slashOf('/GST please'))?.id).toBe('bas')
    expect(findJobSkill(slashOf('  /eod'))?.id).toBe('close')
    expect(findJobSkill(slashOf('/payroll'))).toBeNull()
    expect(isSkillInvocation('Is $5/day good?')).toBe(false)
    expect(isSkillInvocation('what is /bas')).toBe(false)
  })
  it('every built-in has instructions, allowed tools, a template and a cost tier — a skill, not a persona', () => {
    expect(JOB_SKILLS.map(s => s.id)).toEqual(['bas', 'order', 'roster', 'menu', 'close', 'reviews'])
    for (const s of JOB_SKILLS) {
      const c = jobSkillCard(s)
      expect(c.instructions.length, s.id).toBeGreaterThan(40)
      expect(c.allowed_tools.length, s.id).toBeGreaterThan(0)
      expect(c.template.length, s.id).toBeGreaterThan(5)
      expect(['free', 'cheap', 'standard']).toContain(c.cost_tier)
    }
    const all = JOB_SKILLS.flatMap(s => [s.slash, ...s.aliases])
    expect(new Set(all).size, 'slash words must not collide').toBe(all.length)
  })
})
