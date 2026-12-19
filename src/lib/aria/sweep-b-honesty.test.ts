// FIX-SWEEP-B (20 Dec 2026) — honesty sweep over owner pages FIX-HONESTY-1 did not audit. Source rail (client
// pages, no render harness): model text goes through markdownToPlainLines, no fixed "AEST" schedule claims, no
// "looks healthy" on an empty draft, unknown figures render "—". The stripping itself is behaviour-tested in
// markdown-lite's own tests; this proves each surface routes through it.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { markdownToPlainLines } from './markdown-lite'

const root = join(__dirname, '..', '..', '..')
const code = (p: string) => readFileSync(join(root, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

const MODEL_TEXT_SITES: Array<[string, number]> = [
  ['src/app/dashboard/agents/page.tsx', 2],
  ['src/app/dashboard/bookings/page.tsx', 1],
  ['src/app/dashboard/cash-flow/BankTab.tsx', 1],
  ['src/app/dashboard/cash-up/page.tsx', 1],
  ['src/app/dashboard/customers/[id]/page.tsx', 1],
  ['src/app/dashboard/daily-briefing/page.tsx', 2],
  ['src/app/dashboard/delivery/page.tsx', 1],
  ['src/app/dashboard/in-store/page.tsx', 1],
  ['src/app/dashboard/inventory/page.tsx', 1],
  ['src/app/dashboard/loyalty/page.tsx', 1],
  ['src/app/dashboard/missed-demand/page.tsx', 1],
  ['src/app/dashboard/parcel-tracking/page.tsx', 1],
  ['src/app/dashboard/profit-leaks/page.tsx', 1],
  ['src/app/dashboard/reorder/page.tsx', 1],
  ['src/app/dashboard/reviews/page.tsx', 1],
  ['src/app/dashboard/shift-reports/page.tsx', 1],
  ['src/app/dashboard/social/page.tsx', 1],
  ['src/app/dashboard/stocktake/page.tsx', 1],
  ['src/app/dashboard/variance/page.tsx', 1],
  ['src/app/dashboard/weekly-reports/page.tsx', 2],
  ['src/app/dashboard/wholesale/new/page.tsx', 1],
  ['src/components/dashboard/FirstInsightBanner.tsx', 1],
  ['src/components/dashboard/LoyaltyExtensions.tsx', 1],
  ['src/components/dashboard/MorningCommandCentre.tsx', 2],
  ['src/components/dashboard/ProWidgets.tsx', 1],
  ['src/components/dashboard/Prompt55Extensions.tsx', 3],
  ['src/components/dashboard/RecipeInsightsTab.tsx', 1],
  ['src/components/dashboard/RetailDashboard.tsx', 1],
]

describe('model-written text is shown as plain text, never raw markdown', () => {
  it.each(MODEL_TEXT_SITES)('%s routes %i model field(s) through markdownToPlainLines', (file, n) => {
    const src = code(file)
    expect((src.match(/markdownToPlainLines\(String\(/g) ?? []).length).toBeGreaterThanOrEqual(n)
    expect(src).toMatch(/import \{ markdownToPlainLines \} from '@\/lib\/aria\/markdown-lite'/)
  })
  it('the wrapper strips what the owner saw raw', () => {
    // same call shape the pages use: markdownToPlainLines(String(field ?? ''))
    const raw: string | null | undefined = '## Summary\n**Sales** are _up_\n- one\n---'
    const missing = undefined as string | null | undefined
    expect(markdownToPlainLines(String(raw ?? ''))).toBe('Summary\nSales are up\none')
    expect(markdownToPlainLines(String(missing ?? ''))).toBe('')
  })
})

describe('no fixed "AEST" schedule claims in UI copy', () => {
  it.each([
    ['src/app/dashboard/agents/page.tsx', /6am AEST/],
    ['src/app/dashboard/xero/page.tsx', /1am AEST/],
    ['src/app/dashboard/weekly-reports/page.tsx', /Monday 8 AM AEST/],
    ['src/app/dashboard/winback/page.tsx', /suggested_send_time\} AEST/],
    ['src/app/dashboard/settings/reports/page.tsx', />Send time \(AEST\)</],
    ['src/components/dashboard/SchedulePDFButton.tsx', />Send Time \(AEST\)</],
  ])('%s', (file, re) => {
    expect(re.test(code(file))).toBe(false)
  })
})

describe('unknown is not zero, empty is not healthy', () => {
  it('supplier reorder: no "Stock looks healthy" on an empty draft', () => {
    expect(code('src/components/dashboard/Prompt55Extensions.tsx')).not.toMatch(/Stock looks healthy/)
  })
  it('locations: a store whose sales read failed shows — not A$0', () => {
    const s = code('src/app/dashboard/locations/page.tsx')
    expect(s).toMatch(/loc\.salesUnknown \? '—' : fmt\(loc\.rev30\)/)
    expect(s).toMatch(/anySalesUnknown \? '—' : fmt\(totalRev\)/)
  })
  it('wholesale: a failed orders read shows — not $0', () => {
    const s = code('src/app/dashboard/wholesale/page.tsx')
    expect(s).toMatch(/ordersError \? '—' : '\$' \+ monthRevenue/)
    expect(s).toContain("loadJson<{ orders?: WholesaleOrder[]; total?: number }>")
  })
})
