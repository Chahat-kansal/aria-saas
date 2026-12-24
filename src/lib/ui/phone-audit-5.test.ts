import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import { zeroTone, ZERO_TONE } from './zero-tone'
import { probePoints, rectsIntersect, FAB_CLEARANCE_PX, samplePoints } from './fab-dodge'
import { PAGE_TITLES } from './page-titles'
import { hoursRowsToDayText, widgetOpeningHours } from '@/lib/trading-hours'
import { featureLabel, KNOWN_AGENT_KEYS, hasFeatureLabel, summariseUsage } from '@/lib/aria/usage-breakdown'
import { AU_ENGLISH_LINE } from '@/lib/aria/au-english'
import { verticalCopy } from '@/lib/industry/vertical-copy'

// FIX-ROUND-7 — phone audit 5 (/home/claude/reports/Phone audit fifth pass.md), rows V4–V9, V11, U5, 31,
// 44, 50, 59, N20. Mutation checks are recorded in docs/aria/RUN-FIX-ROUND-7.md.

const src = (p: string) => readFileSync(path.join(__dirname, '../..', p), 'utf8')
const inside = (r: { left: number; right: number; top: number; bottom: number }) => ([x, y]: [number, number]) =>
  x >= r.left && x < r.right && y >= r.top && y < r.bottom

describe('V4 — Finance and BAS dates are dd/mm/yyyy', () => {
  it('Finance formats the forecast week and reconciliation dates', () => {
    const f = src('app/dashboard/finance/page.tsx')
    expect(f).toMatch(/week of \{formatAuDate\(/)
    expect(f).toMatch(/\{formatAuDate\(r\.recon_date/)
  })
  it('BAS renders no raw period/due date', () => {
    const b = src('app/dashboard/bas/page.tsx')
    expect(b).not.toMatch(/\{(currentQuarter|currentDraft|d)\.(period_start|period_end|due_date)\}/)
    expect(b).toMatch(/auDate\(currentDraft\.due_date\)/)
  })
})

describe('V5 — trading hours: one row per day on a phone', () => {
  const ed = src('components/settings/TradingHoursEditor.tsx')
  it('the day row is a non-wrapping grid whose selects can shrink', () => {
    const row = ed.slice(ed.indexOf('data-hours-row'), ed.indexOf('data-hours-row') + 200)
    expect(row).toMatch(/gridTemplateColumns: HOURS_ROW_COLUMNS/)
    expect(row).not.toMatch(/flexWrap: 'wrap'/)
    expect(ed).toMatch(/const rowSel[^\n]*minWidth: 0/)
    expect(ed.match(/style=\{rowSel\}/g)?.length).toBe(2)
  })
  it('fits a 500px screen (~410px inside the card) at minimum widths', () => {
    const m = ed.match(/HOURS_ROW_COLUMNS = '([^']+)'/)![1]
    expect(m).toBe('minmax(64px, 92px) auto minmax(0, 1fr) auto minmax(0, 1fr)')
    const closedLabel = 62, to = 14, gaps = 4 * 8, minSelect = 90
    expect(64 + closedLabel + to + gaps + 2 * minSelect).toBeLessThanOrEqual(410)
  })
})

describe('V6 — Website chat reads trading hours', () => {
  const rows = [
    { day_of_week: 1, open_time: '09:00:00', close_time: '17:30:00', is_closed: false },
    { day_of_week: 0, open_time: null, close_time: null, is_closed: true },
  ]
  it('formats business_hours rows, Monday first, omitting unset days', () => {
    expect(hoursRowsToDayText(rows)).toEqual({ Monday: '9:00 am – 5:30 pm', Sunday: 'Closed' })
  })
  it('trading hours win; the widget text is only a fallback (nothing lost)', () => {
    expect(widgetOpeningHours(rows, { Monday: '8-4' }).source).toBe('trading_hours')
    expect(widgetOpeningHours([], { Monday: '8-4', Tuesday: ' ' })).toEqual({ hours: { Monday: '8-4' }, source: 'widget_legacy' })
    expect(widgetOpeningHours(null, null).source).toBe('none')
  })
  it('all three readers go through the loader; the page has no hours inputs', () => {
    expect(src('app/api/public/widget/chat/route.ts')).toMatch(/loadWidgetOpeningHours\(businessId, config\.opening_hours\)/)
    const w = src('app/api/widget/chat/route.ts')
    expect(w).toMatch(/buildWebsiteAssistantContext\(businessId, \{ \.\.\.config, opening_hours: openingHours \}\)/)
    expect(w).toMatch(/const hours = openingHours;/)
    const page = src('app/dashboard/website-chat/page.tsx')
    expect(page).not.toMatch(/opening_hours: \{ \.\.\.c\.opening_hours/)
    expect(page).toMatch(/href="\/dashboard\/settings\?guide=set_hours"/)
    expect(page).toMatch(/opening_hours: config\.opening_hours,/) // stored text kept in the save payload
  })
})

describe('V7 — Community Bio placeholder is a complete example', () => {
  it.each(['retail', 'cafe', 'restaurant'])('%s', ind => {
    const t = verticalCopy(ind).knownForExample
    expect(t).toMatch(/^e\.g\. [A-Z]/)
    expect(t).toMatch(/\.$/)
  })
})

describe('V8 — AI usage shows owner names', () => {
  it('every live agent key has a label', () => {
    expect(KNOWN_AGENT_KEYS.filter(k => !hasFeatureLabel(k))).toEqual([])
  })
  it('the two classifier keys are one row', () => {
    expect(featureLabel('aria_intent_classifier')).toBe(featureLabel('intent_classifier'))
    const now = new Date('2026-12-20T00:00:00Z')
    const row = (k: string) => ({ agent_key: k, model_id: 'm', cost_usd_cents: 1, input_tokens: 1, output_tokens: 1, success: true, created_at: '2026-12-19T00:00:00Z' })
    const s = summariseUsage([row('aria_intent_classifier'), row('intent_classifier')], 7, now)
    expect(s.by_feature).toHaveLength(1)
    expect(s.by_feature[0].calls).toBe(2)
  })
  it('no raw key is shown for ops narrative / router', () => {
    expect(featureLabel('ops_narrative')).not.toMatch(/_|narrative$/)
    expect(featureLabel('ask_aria_router')).not.toMatch(/router/)
  })
})

describe('V9 — Australian English in copy prompts', () => {
  it.each(['app/api/reels/ideas/route.ts', 'app/api/social/calendar/route.ts', 'app/api/aria/slow-day/route.ts', 'app/api/social/media/route.ts'])('%s carries the AU line', f => {
    expect(src(f)).toMatch(/\$\{AU_ENGLISH_LINE\}/)
  })
  it('the line names the spellings', () => expect(AU_ENGLISH_LINE).toMatch(/favourite, colour/))
  it('owner copy swept', () => {
    expect(src('components/dashboard/LoyaltyExtensions.tsx')).not.toMatch(/Behavior-based/)
    expect(src('components/pos/POSLayout.tsx')).not.toMatch(/help center/)
  })
})

describe('V11 / U5 — zero is not an alarm', () => {
  it('zeroTone is neutral for 0 and missing values', () => {
    expect(zeroTone(0, '#ef4444')).toBe(ZERO_TONE)
    expect(zeroTone(null, '#ef4444')).toBe(ZERO_TONE)
    expect(zeroTone(12, '#ef4444')).toBe('#ef4444')
  })
  it('the four pages use it', () => {
    expect(src('app/dashboard/invoices/page.tsx')).toMatch(/color: zeroTone\(val, color\)/)
    expect(src('app/dashboard/churn/page.tsx')).toMatch(/color: zeroTone\(s\.value, s\.color\)/)
    expect(src('app/dashboard/winback/page.tsx')).toMatch(/zeroTone\(totalRev, C\.amber, C\.muted\)/)
    expect(src('app/dashboard/bas/page.tsx')).toMatch(/color: gstTone\(Number\(currentDraft\.net_gst\)\)/)
  })
  it('Missed demand paints var(--bg-base) (the 4B band rule) and no lighter header band', () => {
    const m = src('app/dashboard/missed-demand/page.tsx')
    expect(m).toMatch(/overflow-y-auto" style=\{\{ background: 'var\(--bg-base\)' \}\}/)
    expect(m).not.toMatch(/background: '#13131a'/)
  })
  it('Staff labour/revenue show — with nothing behind them', () => {
    // TEAM-5 — the tiles are gone: the box above them said the same week at award rates, so one page had two wage figures. The one that is left says "none yet".
    expect(src('app/dashboard/staff/page.tsx')).not.toMatch(/LabourMetrics|pay_rate_cents/)
    const s = src('components/staff/NeedsYou.tsx')
    expect(s).toContain("l.hours ? `$${(l.worked_cents / 100).toFixed(0)}` : 'none yet'")
    expect(s).toContain("', no sales recorded'")
  })
})

describe('row 31 / 59 — floating buttons dodge edge overlaps', () => {
  const fab = { left: 444, right: 488, top: 780, bottom: 824 }
  it('the old probe missed the hex field sliver (why it shipped)', () => {
    const hex = { left: 297, right: 445, top: 779, bottom: 817 }
    expect(samplePoints(fab).some(inside(hex))).toBe(false)
    expect(probePoints(fab).some(inside(hex))).toBe(true)
  })
  it('catches help text ending just left of the button (Customer hub links)', () => {
    const text = { left: 47, right: 438, top: 857, bottom: 873 }
    const talk = { left: 443, right: 487, top: 843, bottom: 887 }
    expect(probePoints(talk).some(inside(text))).toBe(true)
  })
  it('content well clear of the button is not flagged', () => {
    const far = { left: 24, right: 444 - FAB_CLEARANCE_PX - 4, top: 780, bottom: 824 }
    expect(probePoints(fab).some(inside(far))).toBe(false)
    expect(rectsIntersect(fab, far)).toBe(false)
  })
  it('FabDodge probes the padded zone', () => {
    const d = src('components/ui/FabDodge.tsx')
    expect(d).toMatch(/probePoints\(home\)/)
    expect(d).toMatch(/rectsIntersect\(zone, tr\)/)
  })
})

describe('row 31 — tab title and sidebar labels', () => {
  it('Ask Aria has its own tab title', () => {
    expect(PAGE_TITLES['/dashboard/ask-aria']).toBe('Ask Aria')
    expect(src('app/dashboard/ask-aria/layout.tsx')).toMatch(/PAGE_TITLES\['\/dashboard\/ask-aria'\]/)
  })
  it('Share and Sharing are told apart', () => {
    const sb = src('components/dashboard/Sidebar.tsx')
    expect(sb).toMatch(/label: 'Share with customers'/)
    expect(sb).toMatch(/label: 'Accountant & partner links'/)
    expect(sb).not.toMatch(/label: 'Sharing'/)
  })
})

describe('row 44 — Studio hero says what the page does', () => {
  it('no ad slogan', () => expect(src('app/dashboard/studio/page.tsx')).not.toMatch(/that actually sell/))
})

describe('N20 — design-system colours on the named surfaces', () => {
  const purple = /#8B5CF6|#A78BFA|#7c3aed|rgba\(139,\s*92,\s*246|rgba\(167,\s*139,\s*250|rgba\(124,\s*58,\s*237/i
  it('Social has no purple', () => expect(src('app/dashboard/social/page.tsx')).not.toMatch(purple))
  it('Inventory insight bar is sage', () => {
    const i = src('app/dashboard/inventory/page.tsx')
    const bar = i.slice(i.indexOf('{/* AI insight card */}'), i.indexOf('{/* AI insight card */}') + 900)
    expect(bar).not.toMatch(purple)
    expect(bar).not.toMatch(/C\.violet/)
  })
  it('Variance view tabs, Custom features tabs, In-store tile, Reels upload card', () => {
    const v = src('app/dashboard/variance/page.tsx')
    expect(v.slice(v.indexOf("(['chart', 'table'] as const)"), v.indexOf("(['chart', 'table'] as const)") + 600)).not.toMatch(purple)
    const p = src('components/dashboard/Prompt55Extensions.tsx')
    expect(p).toMatch(/color: tab === t \? '#7FB897'/)
    expect(src('app/dashboard/in-store/page.tsx')).toMatch(/recipes_suggested, color: C\.green/)
    const r = src('app/dashboard/reels/page.tsx')
    expect(r.slice(r.indexOf('{/* Upload Own Video */}'), r.indexOf('{/* Upload Own Video */}') + 1500)).not.toMatch(purple)
  })
  it('the Instagram brand colour is kept', () => {
    expect(src('components/dashboard/social/SocialConnections.tsx')).toMatch(/#E1306C|#e4405f|#E4405F|instagram/i)
  })
})

describe('row 50 — Audit checks has the standard card', () => {
  it('page mounts AriaSays and the route has an audit-checks branch', () => {
    expect(src('app/dashboard/audit-checks/page.tsx')).toMatch(/<AriaSays businessId=\{businessCtx\.business\?\.id \?\? null\} page="audit-checks" \/>/)
    expect(src('app/api/aria/page-insight/route.ts')).toMatch(/if \(page === 'audit-checks'\)/)
  })
})
