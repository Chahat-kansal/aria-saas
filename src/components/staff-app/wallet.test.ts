import { beforeAll, describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import path from 'path'
import type { ReactElement } from 'react'
import { goalPct, pastWords, readGoal, toCents, walletSums, type WalletView } from '@/lib/staff/wallet'

/**
 * TEAM-2 — the Wallet: its sums, and the pieces as they are actually drawn (compiled with esbuild; this vitest cannot parse .tsx).
 * MUTATION CHECKS (each red, see RUN-TEAM-2.md): unknown pay shown as a number; a request not yet paid taken off the next pay; money taken off after the
 * agreement was taken back; asking for more while a stopped amount is out; early pay offered when it is switched off.
 */
const past = (o: Partial<WalletView['history'][number]>): WalletView['history'][number] => ({ id: 'h', asked_at: '2026-12-20T02:00:00Z', amount_cents: 10000, status: 'paid', paid_at: null, taken_off_pay_cents: 0, ...o })
const view = (o: Partial<WalletView> = {}): WalletView => ({
  on: true, available_cents: 14000, why_not: null, earned_cents: 35000, earned_hours: 10, tax_estimate_cents: 3000, after_tax_cents: 32000, already_taken_cents: 0,
  limit: { share_pct: 50, max_request_cents: null, max_period_cents: null }, period: { from: '2026-12-14', to: '2026-12-16', pay_day: '2026-12-22' },
  authorisation: { withdrawn_on: null, amount_cents: 14000, text: 'I, Sam' }, tips: { cents: null, note: 'Your share is unknown.' }, fees: 'There is no fee and no interest.', history: [], ...o,
})
let ui: Record<string, (p: Record<string, unknown>) => ReactElement>, draw: (name: string, props: Record<string, unknown>) => string
beforeAll(async () => {
  const out = await build({ entryPoints: [path.resolve(__dirname, 'Wallet.tsx')], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'next', 'next/*'], alias: { '@': path.resolve(__dirname, '../..') }, logLevel: 'silent' })
  const { createRequire } = await import('module'), req = createRequire(path.resolve(__dirname, '../../../package.json')), mod = { exports: {} as typeof ui }
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(req, mod, mod.exports)
  ui = mod.exports
  const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server')
  draw = (name, props) => renderToStaticMarkup(createElement(ui[name], props)).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
})
const nothing = { onAsk: () => {}, onStop: () => {} }

describe('the sums', () => {
  it('reads an amount of money or nothing', () => {
    expect(['40', '$1,250.50', '0.5', '0', '-5', '1.234', 'abc', ''].map(toCents)).toEqual([4000, 125050, 50, null, null, null, null, null])
  })
  it('only money already received comes off the next pay; a request still waiting does not', () => {
    const v = view({ already_taken_cents: 15000, history: [past({}), past({ status: 'waiting', amount_cents: 5000 })] })
    expect(walletSums(v)).toEqual({ earned_cents: 32000, to_come_off_cents: 10000, next_pay_cents: 22000, stopped_owing_cents: 0, can_withdraw: true })
  })
  it('after the agreement is taken back nothing comes off, and what is out is said', () => {
    const v = view({ already_taken_cents: 10000, history: [past({})], authorisation: { withdrawn_on: '2026-12-15', amount_cents: 0, text: null } })
    expect(walletSums(v)).toMatchObject({ to_come_off_cents: 0, next_pay_cents: 32000, stopped_owing_cents: 10000, can_withdraw: false })
  })
  it('a pay that cannot be priced stays unknown all the way through', () => {
    expect(walletSums(view({ earned_cents: null, tax_estimate_cents: 0 }))).toMatchObject({ earned_cents: null, next_pay_cents: null })
    expect(goalPct({ what: 'Bike', cents: 50000 }, null)).toBeNull()
  })
  it('says where each request is up to', () => {
    expect(pastWords(past({ taken_off_pay_cents: 10000 }), false)).toBe('Paid to you, and all of it has come off your pay')
    expect(pastWords(past({ taken_off_pay_cents: 4000 }), false)).toBe('Paid to you. $40.00 has come off your pay, $60.00 still to come off')
    expect(pastWords(past({}), true)).toContain('$100.00 does not come off your pay')
  })
  it('a goal is only a comparison, and a broken one is dropped', () => {
    expect(goalPct({ what: 'Bike', cents: 50000 }, 32000)).toBe(64); expect(goalPct({ what: 'Bike', cents: 100 }, 32000)).toBe(100)
    expect(readGoal('{"what":"Bike","cents":50000}')).toEqual({ what: 'Bike', cents: 50000 }); expect([readGoal('nope'), readGoal(null), readGoal('{"what":"x"}')]).toEqual([null, null, null])
  })
})

describe('on screen', () => {
  it('says earned, not yet paid, and never balance, loan, credit or account', () => {
    const v = view({ already_taken_cents: 10000, history: [past({})] })
    const all = [draw('Earned', { v }), draw('EarlyPay', { v, ...nothing }), draw('Tips', { v }), draw('Slips', { slips: [] }), draw('GoalCard', { goal: { what: 'Bike', cents: 50000 }, earned: 32000, onSave: () => {} }), draw('AskSheet', { v, onClose: () => {}, onDone: () => {} }), draw('StopSheet', { v, onClose: () => {}, onDone: () => {} })].join(' ')
    expect(all).toContain('Earned, not yet paid'); expect(all).toContain('about $320.00'); expect(all).toContain('Aria never holds it'); expect(all).toContain('No money is set aside')
    expect(all).not.toMatch(/\b(balance|loan|borrow|credit|account|repay|undefined|NaN|null)\b/i)
  })
  it('unknown pay is the word unknown, with what to do about it', () => {
    const html = draw('Earned', { v: view({ earned_cents: null, tax_estimate_cents: 0 }) })
    expect(html).toContain('Unknown'); expect(html).toContain('Ask your manager to add your rate'); expect(html).not.toContain('$')
  })
  it('switched off: one plain sentence and no button, even if an amount came with it', () => {
    const html = draw('EarlyPay', { v: view({ on: false }), ...nothing })
    expect(html).toContain('has not switched on early pay'); expect(html).not.toContain('Ask for early pay'); expect(html).not.toContain('$')
  })
  it('switched off later: what was taken still shows and the agreement can still be taken back', () => {
    const html = draw('EarlyPay', { v: view({ on: false, why_not: 'Early pay is not switched on at your workplace.', already_taken_cents: 10000, history: [past({})] }), ...nothing })
    expect(html).toContain('Take back my agreement'); expect(html).toContain('$100.00 still to come off'); expect(html).not.toContain('Ask for early pay')
  })
  it('no more early pay is offered while a stopped amount is out', () => {
    const html = draw('EarlyPay', { v: view({ already_taken_cents: 10000, history: [past({})], authorisation: { withdrawn_on: '2026-12-15', amount_cents: 0, text: null } }), ...nothing })
    expect(html).toContain('Talk to your manager'); expect(html).not.toContain('Ask for early pay')
  })
})
