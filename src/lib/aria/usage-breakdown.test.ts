import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { summariseUsage, parseUsageWindow, formatUsd, costCell, featureLabel, melbourneDay, type UsageRow } from './usage-breakdown'

const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const NOW = new Date('2026-12-20T03:00:00Z')   // 2pm in Melbourne
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()
const row = (p: Partial<UsageRow>): UsageRow => ({
  agent_key: 'ask_aria', model_id: 'claude-sonnet-4-6', cost_usd_cents: 1,
  input_tokens: 100, output_tokens: 50, success: true, created_at: ago(1), ...p,
})

describe('PARITY-15A phase 4 · usage & spend — unknown is never zero', () => {
  it('a NULL cost is counted as unknown, not added as 0', () => {
    const s = summariseUsage([row({ cost_usd_cents: 3 }), row({ cost_usd_cents: null })], 7, NOW)
    expect(s.totals.known_cost_cents).toBe(3)
    expect(s.totals.unknown_cost_calls).toBe(1)
    expect(s.total_cost_cents).toBe(3)
    expect(costCell(s.totals).note).toContain('1 call with unknown cost')
  })

  it('when NO call has a recorded cost the total is null and renders "unknown"', () => {
    const s = summariseUsage([row({ cost_usd_cents: null }), row({ cost_usd_cents: null })], 7, NOW)
    expect(s.total_cost_cents).toBeNull()
    expect(formatUsd(s.total_cost_cents)).toBe('unknown')
    expect(costCell(s.by_feature[0]).amount).toBe('unknown')
  })

  it('a 0¢ call that used tokens is flagged as under 1¢ — not presented as free', () => {
    const s = summariseUsage([row({ agent_key: 'daily_briefing_batch', cost_usd_cents: 0, input_tokens: 230, output_tokens: 168 })], 7, NOW)
    expect(s.totals.sub_cent_calls).toBe(1)
    expect(costCell(s.by_feature[0])).toEqual({ amount: 'US$0.00', note: '1 call under 1¢ each, recorded as 0¢' })
  })

  it('groups by feature label (two keys for one feature are one line) and by model, biggest spend first', () => {
    const s = summariseUsage([
      row({ agent_key: 'daily_briefing', cost_usd_cents: 2 }),
      row({ agent_key: 'daily_briefing_batch', cost_usd_cents: 5 }),
      row({ agent_key: 'agents_council', cost_usd_cents: 4, model_id: 'claude-haiku-4-5-20251001' }),
      row({ agent_key: null, model_id: null, cost_usd_cents: 1, success: false }),
    ], 30, NOW)
    expect(s.by_feature.map(b => [b.label, b.known_cost_cents])).toEqual([
      ['Daily briefings', 7], ['Aria council', 4], ['Unlabelled', 1],
    ])
    expect(s.by_model.map(b => b.label)).toEqual(['claude-sonnet-4-6', 'claude-haiku-4-5-20251001', 'Model not recorded'])
    expect(s.totals.failed_calls).toBe(1)
  })

  it('the window is enforced: rows older than N days are excluded', () => {
    const s = summariseUsage([row({ created_at: ago(24 * 6) }), row({ created_at: ago(24 * 8) })], 7, NOW)
    expect(s.totals.calls).toBe(1)
    const s30 = summariseUsage([row({ created_at: ago(24 * 6) }), row({ created_at: ago(24 * 8) })], 30, NOW)
    expect(s30.totals.calls).toBe(2)
  })

  it('days are Melbourne days, one per day in the window, quiet days included', () => {
    const s = summariseUsage([row({ created_at: '2026-12-19T14:30:00Z' })], 7, NOW)   // 1:30am on the 20th in Melbourne
    expect(s.daily).toHaveLength(7)
    expect(s.daily[s.daily.length - 1].date).toBe('2026-12-20')
    expect(s.daily[s.daily.length - 1].calls).toBe(1)
    expect(melbourneDay('2026-12-19T12:59:00Z')).toBe('2026-12-19')
  })

  it('only 7 or 30 days; missing means 30', () => {
    expect(parseUsageWindow(null)).toBe(30)
    expect(parseUsageWindow('7')).toBe(7)
    expect(parseUsageWindow('30')).toBe(30)
    for (const bad of ['0', '14', '365', 'abc', '-7']) expect(parseUsageWindow(bad)).toBeNull()
  })

  it('money is formatted per RULE 6 and labelled US$ (the column is US cents)', () => {
    expect(formatUsd(119)).toBe('US$1.19')
    expect(formatUsd(0)).toBe('US$0.00')
    expect(featureLabel('reliability_eval')).toBe('Answer quality checks')
    expect(featureLabel('some_new_agent')).toBe('some new agent')
  })
})

describe('PARITY-15A phase 4 · the route and page are wired and scoped', () => {
  const ROUTE = code(read('src/app/api/aria/usage/breakdown/route.ts'))
  const PAGE = code(read('src/app/dashboard/settings/ai-usage/page.tsx'))
  const VIEW = code(read('src/components/dashboard/UsageBreakdown.tsx'))
  const SIDEBAR = code(read('src/components/dashboard/Sidebar.tsx'))

  it('business comes from the canon rail and filters every read', () => {
    expect(ROUTE).toContain("withBusinessContext('aria/usage/breakdown', _GET)")
    expect(ROUTE).toContain(".eq('business_id', bid)")
    expect(ROUTE).not.toMatch(/searchParams\.get\('business_id'\)/)
  })

  it('pages past the 1,000-row cap and says so if it stops early', () => {
    expect(ROUTE).toContain('.range(from, from + PAGE - 1)')
    expect(ROUTE).toContain('truncated = true')
  })

  it('a failed read is a 503, never an empty result', () => {
    expect(ROUTE).toMatch(/if \(error\) \{[\s\S]*?status: 503/)
  })

  it('the page renders it, and the page is now reachable from the sidebar', () => {
    expect(PAGE).toContain('<UsageBreakdown />')
    expect(VIEW).toContain("fetch('/api/aria/usage/breakdown?days=' + days)")
    expect(SIDEBAR).toContain("href: '/dashboard/settings/ai-usage'")
  })

  it('the view never formats a cost by hand — every amount goes through the honest formatters', () => {
    expect(VIEW).not.toMatch(/\/ 100\)\.toFixed/)
    expect(VIEW).toContain('costCell(b)')
  })
})
