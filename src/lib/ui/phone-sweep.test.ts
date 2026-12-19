// FIX-SWEEP-B (20 Dec 2026) — the phone-layout follow-up FIX-MOBILE-2 listed: the same broken grid / wide
// table patterns on dashboard pages the phone audit did not cover. The fix is a class hook into the
// ≤640px rail in globals.css (guarded by mobile-rail.test.ts), so desktop is unchanged. This rail asserts
// the hooks stay on, and that no NEW JSX <table> lands on a dashboard page without a phone scroll box.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = join(__dirname, '..', '..')
const dash = join(root, 'app', 'dashboard')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : []
  })
}

// Tables that are not a phone problem, or not this sweep's to change — each with its reason.
const TABLE_ALLOW: Record<string, string> = {
  'daily-briefing/page.tsx:html': 'HTML string for print/email, not rendered in the app',
  'profit-leaks/page.tsx:html': 'HTML string for print',
  'quote-builder/page.tsx:html': 'HTML string for print',
  'stocktake/page.tsx:html': 'HTML string for print',
  'staff/roster/page.tsx': 'parent panel already scrolls; table has its own minWidth',
  'staff/[id]/page.tsx': 'pay-rate / leave history — payroll agent’s domain this run',
  'staff/payroll/page.tsx': 'payroll agent’s domain',
  'staff/timesheets/page.tsx': 'payroll agent’s domain',
  'ask-aria/classic/page.tsx': 'Ask Aria agent’s domain',
  'aria/page.tsx': 'brain agent’s domain',
  'wholesale/[id]/page.tsx': 'the small details table inside an invoice column (line items are wrapped)',
}

describe('dashboard JSX tables scroll inside their own box on a phone', () => {
  const files = walk(dash).filter(f => !relative(dash, f).startsWith('warehouse'))  // warehouse is parked scope
  const offenders: string[] = []
  for (const f of files) {
    const rel = relative(dash, f).split('\\').join('/')
    if (TABLE_ALLOW[rel]) continue
    const lines = readFileSync(f, 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (!/<table[\s>]/.test(line)) return
      // HTML built as a string (print/email) is not a JSX table
      if (/<table style="|'<table|`<table/.test(line) && TABLE_ALLOW[rel + ':html']) return
      const ctx = lines.slice(Math.max(0, i - 3), i + 1).join('\n')
      if (!/m-table-scroll|overflowX: *['"]auto['"]|overflow: *['"]auto['"]|overflow-x/.test(ctx)) offenders.push(`${rel}:${i + 1}`)
    })
  }
  it('has no unwrapped table', () => {
    expect(offenders).toEqual([])
  })
})

// Grids fixed in this sweep: file → class names that must stay on (count ≥ n).
const GRID_HOOKS: Array<[string, string, number]> = [
  ['locations/page.tsx', 'm-stat-row', 1], ['locations/page.tsx', 'm-stack', 1], ['locations/page.tsx', 'm-pad', 1],
  ['social/page.tsx', 'm-stack', 4], ['social/page.tsx', 'm-tab-scroll', 3],
  ['social/calendar/page.tsx', 'm-stack', 1],
  ['invoices/page.tsx', 'm-stat-row', 1], ['invoices/page.tsx', 'm-stack', 1],
  ['cash-flow/page.tsx', 'm-stat-row', 1], ['cash-flow/BankTab.tsx', 'm-stat-row', 1],
  ['slow-day/page.tsx', 'm-stat-row', 1], ['slow-day/page.tsx', 'm-stack', 1],
  ['cash-up/page.tsx', 'm-stat-row', 1], ['cash-up/page.tsx', 'm-stack', 1],
  ['staff/leave/page.tsx', 'm-stat-row', 1],
  ['marketing/page.tsx', 'm-stat-row', 3], ['gift-cards/page.tsx', 'm-stat-row', 1],
  ['studio/page.tsx', 'm-stack', 1], ['pos/modifiers/page.tsx', 'm-stack', 1],
  ['agents/page.tsx', 'm-stat-row', 5], ['profit-leaks/page.tsx', 'm-stat-row', 1],
  ['competitors/page.tsx', 'm-stack', 1], ['compliance/page.tsx', 'm-stat-row', 1],
  ['reviews/page.tsx', 'm-stack', 1], ['quote-builder/page.tsx', 'm-stat-row', 1], ['quote-builder/page.tsx', 'm-stack', 1],
  ['timed-prices/page.tsx', 'm-stack', 1], ['customer-tabs/page.tsx', 'm-stat-row', 2],
  ['system-health/page.tsx', 'm-stat-row', 1], ['bookings/page.tsx', 'm-stat-row', 1], ['bookings/page.tsx', 'm-stack', 1],
  ['pos/page.tsx', 'm-stat-row', 1], ['supplier-import/page.tsx', 'm-stat-row', 1], ['autopilot/page.tsx', 'm-stat-row', 1],
  ['winback/page.tsx', 'm-stat-row', 2], ['bundles/page.tsx', 'm-stack', 1],
  ['community/page.tsx', 'm-stat-row', 1], ['community/CommunityAnalytics.tsx', 'm-stat-row', 1],
  ['wholesale/[id]/page.tsx', 'm-stack', 1], ['wholesale/[id]/review/page.tsx', 'm-stack', 1],
  ['bas/page.tsx', 'm-table-scroll', 2], ['shift-reports/page.tsx', 'm-stack', 2],
]

describe.each(GRID_HOOKS)('%s keeps its phone hook %s', (file, cls, n) => {
  it(`has ≥${n}`, () => {
    const src = readFileSync(join(dash, file), 'utf8')
    const count = (src.match(new RegExp(`className="[^"]*\\b${cls}\\b`, 'g')) ?? []).length
    expect(count).toBeGreaterThanOrEqual(n)
  })
})
