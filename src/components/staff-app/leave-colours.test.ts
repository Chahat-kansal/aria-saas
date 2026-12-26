/**
 * TEAM-8 — Leave, My hours and Pay slips as they are drawn: every word has a colour of its own page, never the dark dashboard's pale text (an open pay
 * slip was pale grey on white). Drawn WITHOUT the staff shell, so what the shell gives cannot hide a word that has none.
 * MUTATION CHECKS (each red, listed in reports/team8/leave.md): P1 the slip's own ink taken away; P2 the shell's ink taken away; P3 a dashboard colour used.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const req = createRequire(path.resolve('package.json')), SRC = path.resolve(__dirname, '../..'), React = req('react') as typeof import('react')
let box: HTMLElement, close: () => void = () => {}, answers: Record<string, unknown>
async function open(file: string) {
  const out = await build({ stdin: { contents: `export { default as Page } from ${JSON.stringify(path.resolve(SRC, file))}`, resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'next', 'next/*'], alias: { '@': SRC }, logLevel: 'silent' })
  const Link = ({ href, children, ...p }: { href: string; children: unknown }) => React.createElement('a', { href, ...p }, children as never), own = (id: string) => (id === 'next/link' ? { __esModule: true, default: Link } : req(id)), mod = { exports: {} as Record<string, unknown> }
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(own, mod, mod.exports)
  const { createRoot } = req('react-dom/client') as typeof import('react-dom/client'), { act } = req('react-dom/test-utils') as { act: (f: () => Promise<void> | void) => Promise<void> }, root = createRoot(box)
  await act(async () => { root.render(React.createElement(mod.exports.Page as never)); await new Promise(r => setTimeout(r, 40)) }); close = () => root.unmount()
  return async (words: string) => { const b = [...document.querySelectorAll('button')].find(x => x.textContent === words); expect(b, `no button "${words}"`).toBeTruthy(); await act(async () => { b!.click(); await new Promise(r => setTimeout(r, 40)) }) }
}
/** Words with no colour on them or on anything around them in the page: those would take whatever the app outside gives. */
function pale(): string[] {
  const out: string[] = [], walk = document.createTreeWalker(document.body, 4)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent?.trim()) continue
    let e = n.parentElement, c = ''
    while (e && !(c = e.style.color)) e = e.parentElement
    if (!c || c.includes('var(')) out.push(`${n.textContent.trim().slice(0, 60)} (${c || 'no colour'})`)
  }
  return out
}
beforeEach(() => {
  const w = new JSDOM('<!doctype html><body><div id="a"></div></body>', { url: 'http://localhost/staff/portal' }).window
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'HTMLElement', 'Node', 'CustomEvent', 'Event'] as const) vi.stubGlobal(k, k === 'window' ? w : (w as unknown as Record<string, unknown>)[k])
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); box = w.document.getElementById('a')!; answers = {}
  vi.stubGlobal('fetch', async (url: string) => { const k = Object.keys(answers).find(x => String(url).startsWith(x)); return new Response(JSON.stringify(k ? answers[k] : { error: 'down' }), { status: k ? 200 : 500 }) })
})
afterEach(() => { close(); close = () => {}; vi.unstubAllGlobals() })

const line = (type: string, o = {}) => ({ type, hours: 7.6, pay_rate_cents: 3000, pay_cents: 22800, reason: 'Annual leave, approved: paid at the base rate.', ...o })
const week = { from: '2027-02-01', to: '2027-02-07', finished: true, total_hours: 7.6, pay_cents: 22800, confirmed: false, can_confirm: true, paid: false, state: 'waiting', totals: [line('ordinary')],
  days: [{ day: '2027-02-01', rostered: [{ start: '08:00', end: '16:06', break_min: 30 }], sheets: [{ id: 's1', in: '08:00', out: '16:06', break_min: 30, hours: 7.6, approved: false, running: false }], leave: [], total_hours: 7.6, lines: [line('ordinary')] }, { day: '2027-02-02', rostered: [{ start: '08:00', end: '16:06', break_min: 0 }], sheets: [], leave: [{ id: 'l' }], total_hours: 0, lines: [line('leave')] }],
  history: [{ day: '2027-02-01', text: 'The owner changed finish 16:00 to 16:06 on 03/02/2027.' }], corrections: [{ day: '2027-02-01', old: 'a', now: 'b', text: 'The owner corrected this.', pay_cents: 100 }], claims: ['waiting', 'kept', 'changed', 'approved'].map((state, i) => ({ at: `2027-02-0${i + 1}`, day: '2027-02-01', says: {}, why: 'Wrong', state, answer: 'Seen', by_name: null, sheet_id: 's1' })) }
const slip = { run_id: 'r1', staff_member_id: 'k', employer: { name: 'Shop', abn: '1' }, employee: 'Kit', period: { from: '2027-02-01', to: '2027-02-07' }, paid_on: null, approved: true, gross_cents: 100, net_cents: 80, tax_cents: 20, ordinary: { rate_cents: 3000, hours: 38, cents: 114000 }, penalties_cents: 500, casual_note: 'The hourly rate includes casual loading.', pay_lines: [{ label: 'Saturday', detail: '3 h at $30.00', cents: 9000, reason: 'Saturday rate.' }],
  allowances: [{ label: 'Laundry', cents: 100 }], leave: [{ label: 'Annual leave', hours: 7.6, cents: 22800 }], deductions: [{ label: 'Union', cents: 10, paid_to: 'The union' }], early_pay: [{ label: 'Early pay you already received on 01/02/2027', cents: 5 }], super: { cents: 12, rate: 12, fund: null }, ytd_gross_cents: 100, missing: [], notes: [] }

describe('every word has its page’s own colour', () => {
  it('pay slips, with one open and every kind of line on it', async () => { answers = { '/api/staff/payslips/me': { payslips: [slip, { ...slip, run_id: 'r2', paid_on: '2027-02-09' }], leave_left: { as_at: '2027-02-10', rows: [{ leave_type: 'annual', label: 'Annual leave', days: 5 }] } } }; await open('app/staff/payslips/page.tsx'); for (const x of ['Gross pay', 'Net pay', 'Union', 'Saturday', 'Leave left on']) expect(box.textContent).toContain(x); expect(pale()).toEqual([]) })
  it('my hours, with each day, every answer to a claim, and the "something is wrong" sheet', async () => {
    answers = { '/api/staff/portal/timesheets': { timezone: 'Australia/Melbourne', today: '2027-02-10', questions: [{ sheet_id: 's1', clock_in: '2027-01-31T21:00:00Z', text: 'Did you stay?', at: 'x' }], weeks: [week, { ...week, from: '2027-01-25', to: '2027-01-31', pay_cents: null, confirmed: true, can_confirm: false }] } }
    const press = await open('app/staff/portal/timesheets/page.tsx'); expect(box.textContent).toContain('Rostered'); expect(pale()).toEqual([]); await press('Something is wrong'); await press('Tue, 2 Feb'); expect(document.body.textContent).toContain('The right start'); expect(pale()).toEqual([])
  })
  it('leave, with every state, and the asking sheet with its answer', async () => {
    const l = (status: string, o = {}) => ({ id: status, leave_type: 'annual', start_date: '2027-03-01', end_date: '2027-03-05', days_taken: 5, status, notes: 'Trip', part: null, declined_because: null, cancel_asked: null, can_cancel: null, ...o })
    answers = { '/api/staff/portal/leave/preview': { hours: 38, days: 5, bases: [], words: ['Worked out from the published roster.'], holidays: [], balance: { today: 9, then: 9, after: 4, waiting: 1, builds_up: true }, no_balance: null, shifts: [{ start: '2027-03-01T08:00:00', end: '2027-03-01T16:00:00' }], enough: false }, '/api/staff/portal/leave': { leave: [l('pending', { can_cancel: 'now' }), l('approved', { cancel_asked: { on: '2027-02-01', why: null } }), l('declined', { declined_because: 'Busy' }), l('cancelled')], balances: [{ leave_type: 'annual', remaining_days: 9, as_at: 'x' }], today: '2027-02-10', casual: false } }
    const press = await open('app/staff/portal/leave/page.tsx'); expect(pale()).toEqual([]); await press('Cancel this request'); await press('Ask for leave'); expect(document.body.textContent).toContain('Kind of leave'); expect(pale()).toEqual([])
  })
  it('a read that fails is said in ink too', async () => { for (const f of ['app/staff/payslips/page.tsx', 'app/staff/portal/timesheets/page.tsx', 'app/staff/portal/leave/page.tsx']) { await open(f); expect(box.textContent).toContain('could not be loaded'); expect(pale()).toEqual([]); close(); close = () => {} } })
})

describe('the whole staff app', () => {
  it('its shell gives every page ink, so a word that names no colour can be read', () => {
    const roots = readFileSync(path.resolve(SRC, 'app/staff/StaffShell.tsx'), 'utf8').match(/className="min-h-screen" style=\{\{[^}]*\}\}/g) ?? []; expect(roots).toHaveLength(2); for (const r of roots) expect(r).toContain('color: T.ink')
  })
  it('no staff page or piece asks for a dashboard colour', () => {
    const files = (d: string): string[] => readdirSync(d).flatMap(f => { const p = path.join(d, f); return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(p) ? [p] : [] })
    const bad = [...files(path.resolve(SRC, 'app/staff/portal')), ...files(path.resolve(SRC, 'app/staff/payslips')), ...files(path.resolve(SRC, 'components/staff-app'))].filter(f => /var\(--(text|bg|divider)-?/.test(readFileSync(f, 'utf8').replace(/export function AskAboutHours[\s\S]*$/, '')))   // AskAboutHours is the manager's half of that file, drawn on the dashboard
    expect(bad.map(f => path.relative(SRC, f))).toEqual([])
  })
})
