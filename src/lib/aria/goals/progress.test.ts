import { describe, it, expect } from 'vitest'
import { goalWindow, shapeProgress, progressLine } from './progress'
import { buildGoalCampaignDraft } from './campaign-draft'
import { goalFact } from './goals'

const g = { id: 'g', title: 'Christmas trading', target_metric: 'revenue', target_value: 30000, target_unit: 'aud', baseline_value: null, period_start: '2026-12-01', period_end: '2026-12-31', created_at: '2026-11-20T00:00:00Z' }

describe('OTHER-AI-45 P5 — goal progress is a ledger number', () => {
  it('window: the goal period, cut at today; days left from the venue date', () => {
    expect(goalWindow(g, '2026-12-21')).toEqual({ from: '2026-12-01', to: '2026-12-21', days_left: 10 })
    expect(goalWindow({ ...g, period_start: null }, '2026-12-21').from).toBe('2026-11-20')
  })
  it('measured: value, share of target and the gap', () => {
    const p = shapeProgress(g, 21000, 'aud', goalWindow(g, '2026-12-21'), null)
    expect(p).toMatchObject({ share_of_target: 0.7, gap: 9000, days_left: 10 })
    expect(progressLine(p, 30000)).toBe('Progress (measured from your records, 2026-12-01 to 2026-12-21): $21000.00 of $30000.00 (70%) — $9000.00 to go, 10 days left.')
  })
  it('unknown is unknown, with its reason — never 0', () => {
    const p = shapeProgress({ ...g, target_metric: 'gross_profit_pct' }, null, null, goalWindow(g, '2026-12-21'), 'gross profit needs real product costs')
    expect(p.value).toBeNull()
    expect(p.gap).toBeNull()
    expect(progressLine(p, 30)).toBe('Progress: unknown — gross profit needs real product costs.')
  })
  it('the chat inside the goal is handed the measured line; without one it still says nothing was measured', () => {
    const base = { ...g, instructions: null, status: 'active' }
    expect(goalFact({ ...base, progress_line: 'Progress (measured from your records, 2026-12-01 to 2026-12-21): $21000.00 of $30000.00 (70%).' })).toContain('$21000.00 of $30000.00')
    expect(goalFact(base)).toContain('No progress figure toward this target has been measured')
    expect(goalFact({ ...base, progress_line: 'Progress: unknown — x.' })).toContain('Do not estimate it.')
  })
})

describe('OTHER-AI-45 P5 — goal → campaign draft (a proposal; nothing sent)', () => {
  const w = goalWindow(g, '2026-12-21')
  const measured = shapeProgress(g, 21000, 'aud', w, null)
  it('drafts for a measured gap: no offer invented, opt-out included, says nothing is sent', () => {
    const d = buildGoalCampaignDraft(g, measured, 'Progress: …', 'Sip Café', 42)
    if ('refused' in d) throw new Error(d.refused)
    expect(d.draft_text).toMatch(/Reply STOP to opt out\.$/)
    expect(d.draft_text).not.toMatch(/%|\$|free|discount/i)
    expect(d.subtitle).toMatch(/nothing sent/)
    expect(d.reason).toMatch(/Approving saves this as your plan/)
  })
  it('refuses when progress is unknown, the target is met, the metric is not measurable, or nobody consented', () => {
    expect(buildGoalCampaignDraft(g, shapeProgress(g, null, 'aud', w, 'no sales'), '', 'Sip', 5)).toHaveProperty('refused')
    expect(buildGoalCampaignDraft(g, shapeProgress(g, 31000, 'aud', w, null), '', 'Sip', 5)).toHaveProperty('refused')
    expect(buildGoalCampaignDraft({ ...g, target_metric: 'labour_pct' }, measured, '', 'Sip', 5)).toHaveProperty('refused')
    expect(buildGoalCampaignDraft(g, measured, '', 'Sip', 0)).toHaveProperty('refused')
  })
})
