// FIX-ROUND-3A Phase 6 — wrong statements from phone audit 2 that are plain copy/branching in pages.
// A source rail (comments stripped, so fixes may quote the old copy) plus the branch order where a
// model call used to fill an empty state. Behaviour-tested pieces live in plan-badge.test.ts and
// ax-welcome-copy.test.ts.
process.env.TZ = 'UTC'
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..', '..')
const code = (p: string) => readFileSync(join(root, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('phone audit 2 — wrong statements stay fixed', () => {
  it('row 36: community engagement is "—" with no reach, not "0%"', () => {
    expect(code('src/app/dashboard/community/CommunityAnalytics.tsx')).toMatch(/data\.reach_total > 0 \? `\$\{data\.engagement_rate\}%` : '—'/)
  })
  it('rows 31/61: the sidebar badge comes from planBadge(), not a hard-coded "All features unlocked"', () => {
    const s = code('src/components/dashboard/Sidebar.tsx')
    expect(s).not.toMatch(/>All features unlocked</)
    expect(s).toMatch(/planBadge\(business\)\.sub/)
  })
  it('N14: daily brief — no "there" fallback, no unverified "every 6 hours", venue-clock greeting', () => {
    const s = code('src/components/dashboard/DailyBriefingModal.tsx')
    expect(s).not.toMatch(/\?\? 'there'/)
    expect(s).not.toMatch(/every 6 hours/)
    expect(s).toMatch(/hourOfDayAEST\(/)
  })
  it('N12: the SEO empty state points at this page, not Settings', () => {
    expect(code('src/components/dashboard/AriaSays.tsx')).not.toMatch(/Settings → SEO/)
  })
  it('N11/row 48: parcel tracking has its own insight key', () => {
    expect(code('src/app/dashboard/parcel-tracking/page.tsx')).toMatch(/page="parcel-tracking"/)
    const r = code('src/app/api/aria/page-insight/route.ts')
    expect(r).toMatch(/page === 'parcel-tracking'/)
    const d = r.slice(r.indexOf("if (page === 'delivery')"))
    expect(d.slice(0, 600)).toMatch(/third_party_delivery_orders/)
  })
  it('row 46 / N11: orders and delivery answer "no data" BEFORE any model call', () => {
    const r = code('src/app/api/aria/page-insight/route.ts')
    for (const key of ['orders', 'delivery', 'parcel-tracking']) {
      const b = r.slice(r.indexOf(`if (page === '${key}')`))
      const block = b.slice(0, b.indexOf('\n    }\n'))
      expect(block.indexOf('no_data: true'), key).toBeGreaterThan(-1)
      expect(block.indexOf('no_data: true'), key).toBeLessThan(block.indexOf('callClaude('))
    }
  })
  it('N15: the dashboard feed is "Recent activity" and its times carry the day', () => {
    expect(code('src/components/dashboard/RetailDashboard.tsx')).not.toMatch(/>Activity today</)
    expect(code('src/app/api/aria/activity-narrative/route.ts')).toMatch(/formatVenueInstant\(dateStr, tz\)/)
  })
})
