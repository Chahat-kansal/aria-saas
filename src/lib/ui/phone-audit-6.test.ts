import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import path from 'path'

// FIX-ROUND-8 — phone audit 6 (/home/claude/reports/Phone audit sixth pass.md), rows W4–W8, V11, N20.
// W1 is tested in lib/integrations/import-status.test.ts, W2/W3 in lib/aria/all-clear-verdict.test.ts,
// W7 in lib/aria/bas-quarter-facts.test.ts. Mutation checks are recorded in docs/aria/RUN-FIX-ROUND-8.md.

const SRC = path.join(__dirname, '../..')
const src = (p: string) => readFileSync(path.join(SRC, p), 'utf8')
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(f) && !/\.test\./.test(f)) out.push(p)
  }
  return out
}

describe('W4 — Fraunces is loaded, and inline stacks use the loaded face', () => {
  const layout = src('app/layout.tsx')
  it('root layout loads Fraunces through next/font (italic) and exposes --font-fraunces on <body>', () => {
    expect(layout).toMatch(/import \{[^}]*\bFraunces\b[^}]*\} from 'next\/font\/google'/)
    expect(layout).toMatch(/const fraunces = Fraunces\(\{[^}]*style: \['normal', 'italic'\][^}]*variable: '--font-fraunces'/)
    expect(layout).toMatch(/<body className=\{`[^`]*\$\{fraunces\.variable\}/)
  })
  // next/font serves the face under a generated family name, so a literal 'Fraunces' in an inline style never
  // matches it. Every inline fontFamily naming Fraunces must go through the variable (fallback kept).
  // Exempt: the POS terminal page (CLAUDE.md: terminal page edits are additive only) — listed in the run log.
  const EXEMPT = [/app\/pos\/\(fullscreen\)\/terminal\/page\.tsx$/]
  it('no inline fontFamily names Fraunces without var(--font-fraunces, …)', () => {
    const off: string[] = []
    for (const f of walk(SRC)) {
      if (EXEMPT.some(r => r.test(f))) continue
      readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
        if (!/fontFamily/.test(l)) return
        for (const m of l.matchAll(/(['"])((?:(?!\1).)*)\1/g)) {
          const v = m[2]
          if (/Fraunces/.test(v) && !/var\(--font-(fraunces|display), /.test(v)) off.push(`${path.relative(SRC, f)}:${i + 1}  ${v}`)
        }
      })
    }
    expect(off).toEqual([])
  })
})

describe('W5 — Loyalty tab strip scrolls in place, not the page', () => {
  it('the 7-tab row carries m-tab-scroll (≤640px: nowrap + overflow-x inside the strip)', () => {
    const p = src('app/dashboard/loyalty/page.tsx')
    expect(p).toMatch(/<div className="m-tab-scroll" style=\{\{ display: 'flex', gap: 4, borderBottom/)
    const css = src('app/globals.css')
    expect(css).toMatch(/\.m-tab-scroll \{\s*display: flex !important; flex-wrap: nowrap !important; overflow-x: auto !important;/)
  })
})

describe('W6 — a page\'s own floating control dodges content like the 🧠/A buttons', () => {
  it('Website chat\'s Preview widget control opts in (except while the preview is open)', () => {
    const p = src('app/dashboard/website-chat/page.tsx')
    expect(p).toMatch(/className=\{`m-bottom-bar \$\{previewOpen \? '' : 'm-float-dodge '\}fixed bottom-6 right-6 z-30`\}/)
  })
  it('FabDodge probes m-float-dodge with the same rule and writes data-float-state', () => {
    const d = src('components/ui/FabDodge.tsx')
    expect(d).toMatch(/covering\(FLOAT_DODGE_SELECTOR\)/)
    expect(d).toMatch(/setAttribute\(FLOAT_STATE_ATTR, decideFabState\(/)
    expect(d).toMatch(/!e\.closest\(FLOAT_DODGE_SELECTOR\)/) // never counts itself as the content under it
  })
  it('CSS tucks it to a tab while covering and hides it while a field has focus (phone only)', () => {
    const css = src('app/globals.css')
    const phone = css.slice(css.indexOf('@media (max-width: 640px)'))
    expect(phone).toMatch(/body\[data-float-state="tucked"\] \.m-float-dodge \{ transform: translateX\(/)
    expect(phone).toMatch(/body\[data-float-state="hidden"\] \.m-float-dodge \{[^}]*pointer-events: none/)
  })
})

describe('W8 — trading-hours help text uses the business-type word', () => {
  it('retail says "online shop", café says "menu"', async () => {
    const { verticalCopy } = await import('@/lib/industry/vertical-copy')
    expect(verticalCopy('retail').tradingHoursShownOn).toBe('Shown on your online shop and booking pages')
    expect(verticalCopy(null).tradingHoursShownOn).not.toMatch(/menu/)
    expect(verticalCopy('cafe').tradingHoursShownOn).toMatch(/menu/)
  })
  it('the editor renders it and no longer hard-codes "menu"', () => {
    const ed = src('components/settings/TradingHoursEditor.tsx')
    expect(ed).toMatch(/\{vc\.tradingHoursShownOn\}, and used by Aria/)
    expect(ed).not.toMatch(/Shown on your menu/)
  })
})

describe('V11 — remaining warning-coloured zeros are neutral (zeroTone)', () => {
  it('Missed demand, Reels, Wholesale, Parcel tracking route their tile colour through zeroTone', () => {
    expect(src('app/dashboard/missed-demand/page.tsx')).toMatch(/label: 'Pending Analysis', value: pending, color: zeroTone\(pending, '#fbbf24'\)/)
    expect(src('app/dashboard/reels/page.tsx')).toMatch(/color: zeroTone\(totalSpent, T\.gold, T\.textDim\)/)
    const w = src('app/dashboard/wholesale/page.tsx')
    expect(w).toMatch(/label="Outstanding"[^\n]*color=\{ordersError \? C\.tertiary : zeroTone\(outstanding, C\.warning, C\.tertiary\)\}/)
    expect(w).toMatch(/label="Active accounts"[^\n]*color=\{ordersError \? C\.tertiary : zeroTone\(activeAccounts, C\.accent, C\.tertiary\)\}/)
    expect(src('app/dashboard/parcel-tracking/page.tsx')).toMatch(/label: 'In transit',\s+value: String\(inTransitCt\),\s+Icon: Truck,\s+color: zeroTone\(inTransitCt, C\.green, C\.dim\)/)
  })
  it('Xero "Not connected" is neutral, not red', () => {
    const x = src('app/dashboard/xero/page.tsx')
    expect(x).toMatch(/color: status\?\.connected \? '#22C55E' : 'var\(--text-secondary, #A8B5A8\)'/)
    expect(x).not.toMatch(/status\?\.connected \? [^:]+: '#EF4444'/)
  })
})

describe('N20 — off-palette leftovers', () => {
  const PURPLE = /#(8B5CF6|A78BFA|7C3AED)\b/i
  it('the named surfaces are on palette', () => {
    expect(src('components/dashboard/Prompt55Extensions.tsx')).toMatch(/color: '#7FB897'[^\n]*>✦ Variance trend & theft detection/)
    const cf = src('app/dashboard/cash-flow/page.tsx')
    expect(cf).toMatch(/border: horizon === h \? '1px solid ' \+ C\.violet/)
    expect(cf).not.toMatch(/horizon === h \? '1px solid ' \+ C\.amber/)
  })
  it('POS PIN hexagon is redrawn in sage by additive CSS only (POSShell untouched)', () => {
    const css = src('styles/pos-design-system.css')
    expect(css).toMatch(/svg\[viewBox="0 0 32 32"\] > path\[stroke="#8B5CF6"\] \{ stroke: #7FB897; \}/)
    expect(css).toMatch(/svg\[viewBox="0 0 32 32"\] > circle\[fill="#8B5CF6"\] \{ fill: #7FB897; \}/)
  })
  // Purple that remains is brand/platform, a data category (status, tier, chart series, avatar, agent identity)
  // or the parked warehouse vertical — the kept list with reasons is in docs/aria/RUN-FIX-ROUND-8.md (P6).
  // A NEW file with purple fails here: decide whether it is a category before adding it.
  const KEPT = new Set('app/dashboard/agents/page.tsx app/dashboard/audit-checks/page.tsx app/dashboard/bas/page.tsx app/dashboard/cash-flow/BankTab.tsx app/dashboard/churn/page.tsx app/dashboard/community/page.tsx app/dashboard/competitors/page.tsx app/dashboard/delivery/page.tsx app/dashboard/page.tsx app/dashboard/parcel-tracking/page.tsx app/dashboard/pos/customers/page.tsx app/dashboard/pos/online/page.tsx app/dashboard/pos/promotions/page.tsx app/dashboard/quote-builder/page.tsx app/dashboard/reels/page.tsx app/dashboard/social/calendar/page.tsx app/dashboard/staff/inventory-team/page.tsx app/dashboard/staff/new/page.tsx app/dashboard/staff/page.tsx app/dashboard/staff/performance/page.tsx app/dashboard/warehouse/page.tsx app/dashboard/warehouse/purchase-orders/page.tsx app/dashboard/warehouse/replenish/page.tsx components/dashboard/AnnouncementBanner.tsx components/dashboard/AriaBriefingCard.tsx components/dashboard/BlockRenderer.tsx components/dashboard/ChartBlock.tsx components/dashboard/InventoryValuePanel.tsx components/dashboard/LoyaltyExtensions.tsx components/dashboard/Prompt55Extensions.tsx'.split(' '))
  it('no dashboard file outside the kept list uses the old purples', () => {
    const off = [...walk(path.join(SRC, 'app/dashboard')), ...walk(path.join(SRC, 'components/dashboard'))]
      .map(f => path.relative(SRC, f))
      .filter(f => !KEPT.has(f) && PURPLE.test(readFileSync(path.join(SRC, f), 'utf8')))
    expect(off).toEqual([])
  })
})
