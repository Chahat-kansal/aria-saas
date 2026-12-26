import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import path from 'path'
import { loyaltyFacts, shareOfEnrolled } from './insight-window'
import { liftInsightPath, withInsightLink, INSIGHT_LINK_ROUTES, finishInsight } from './insight-text'

// FIX-ROUND-7 P1 — phone audit 5, V2 (Loyalty "the program is live" vs Share "Not yet configured";
// "0% of enrolled" with nobody enrolled) and V10 (Cash flow card printing "(/pos/products)" as text).
// MUTATION CHECKS (docs/aria/RUN-FIX-ROUND-7.md): drop the setup line from loyaltyFacts → red;
// make liftInsightPath return the text unchanged → red.

describe('V2 — loyalty facts', () => {
  const base = { aboutToLapse: 0, topPoints: 0, windowNote: '' }
  it('says the program is NOT set up when enrolment is off', () => {
    const r = loyaltyFacts({ ...base, configured: false, enrolled: 3 })
    expect(r.ctx).toMatch(/NOT set up/)
    expect(r.verdict).toBeNull()
  })
  it('says it is set up when enrolment is on', () => {
    expect(loyaltyFacts({ ...base, configured: true, enrolled: 3 }).ctx).toMatch(/set up — customers can join/)
  })
  it('nobody enrolled + not configured → deterministic setup verdict, never "live"', () => {
    const r = loyaltyFacts({ ...base, configured: false, enrolled: 0 })
    expect(r.verdict).toMatch(/isn't set up/)
    expect(r.verdict).not.toMatch(/live/)
  })
  it('nobody enrolled + configured → says so', () => {
    expect(loyaltyFacts({ ...base, configured: true, enrolled: 0 }).verdict).toMatch(/set up, but no customers have joined/)
  })
  it('unknown setup is unknown, never guessed', () => {
    const r = loyaltyFacts({ ...base, configured: null, enrolled: 0 })
    expect(r.ctx).toMatch(/unknown/)
    expect(r.verdict).toBeNull()
  })
  it('"% of enrolled" is — with nobody enrolled', () => {
    expect(shareOfEnrolled(0, 0)).toBe('—')
    expect(shareOfEnrolled(1, 4)).toBe('25% of enrolled')
  })
  it('the route reads the same flag Share reads and uses loyaltyFacts', () => {
    const src = readFileSync(path.join(__dirname, '../../app/api/aria/page-insight/route.ts'), 'utf8')
    const block = src.slice(src.indexOf("if (page === 'loyalty')"), src.indexOf("if (page === 'customers')"))
    expect(block).toMatch(/pos_loyalty_config'\)\.select\('public_enrol_enabled'\)/)
    expect(block).toMatch(/loyaltyFacts\(/)
    const loyaltyPage = readFileSync(path.join(__dirname, '../../app/dashboard/loyalty/page.tsx'), 'utf8')
    expect(loyaltyPage).toMatch(/shareOfEnrolled\(stats\.active_this_month, stats\.enrolled\)/)
  })
})

describe('V10 — an in-app route in an insight becomes the link', () => {
  const shipped = 'No sales and no recorded expenses yet — the clock starts when you add your first product and make your first sale. Add your products in Aria now at Products (/pos/products) so the till is ready to ring.'
  it('the shipped sentence survives finishInsight (why it printed)', () => {
    expect(finishInsight(shipped)).toContain('(/pos/products)')
  })
  it('lifts the path out and keeps the sentence', () => {
    const r = liftInsightPath(shipped)
    expect(r.path).toBe('/pos/products')
    expect(r.text).toBe('No sales and no recorded expenses yet — the clock starts when you add your first product and make your first sale. Add your products in Aria now at Products so the till is ready to ring.')
  })
  it('an unknown route is left alone (never a link to a page that does not exist)', () => {
    expect(liftInsightPath('Go to Widgets (/pos/widgetz).').path).toBeNull()
  })
  it('replaces a self link, keeps a real destination', () => {
    expect(withInsightLink({ insight: shipped, link: '/dashboard/cash-flow' }, '/dashboard/cash-flow').link).toBe('/pos/products')
    expect(withInsightLink({ insight: shipped, link: '/dashboard/orders' }, '/dashboard/cash-flow').link).toBe('/dashboard/orders')
    expect(withInsightLink<{ insight: string; link?: string }>({ insight: shipped }, null).link).toBe('/pos/products')
  })
  it('every liftable route has a page', () => {
    const app = path.join(__dirname, '../../app')
    // a route may live inside a route group, e.g. /pos/terminal → app/pos/(fullscreen)/terminal
    const exists = (r: string) => existsSync(path.join(app, r, 'page.tsx')) ||
      existsSync(path.join(app, r.replace(/^\/pos\//, '/pos/(fullscreen)/'), 'page.tsx'))
    const missing = [...INSIGHT_LINK_ROUTES].filter(r => !exists(r))
    expect(missing).toEqual([])
  })
  it('the route wraps every branch', () => {
    const src = readFileSync(path.join(__dirname, '../../app/api/aria/page-insight/route.ts'), 'utf8')
    expect(src).toMatch(/export const POST = withErrorCapture\('aria\/page-insight', req => inSlowLane\(\(\) => _POSTLinked\(req\)\)\)/)   // SPEED-2: in the slow lane, same wrapper
  })
})
