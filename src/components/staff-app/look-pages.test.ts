/**
 * TEAM-8 — the look lane's pages as they are drawn and pressed (compiled with esbuild; this vitest cannot parse .tsx), and a read of every page of the lane.
 * MUTATION CHECKS (each red, listed in reports/team8/look.md): opening the inbox marks a must-read as read; the button left off its text until read taken away; a page
 * hidden when its check failed; a link dropped from More; the notice about a handbook page left in the list; Home's count without the handbook; a px text size.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const req = createRequire(path.resolve('package.json')), SRC = path.resolve(__dirname, '../..')
type Calls = Array<{ url: string; method: string; body: unknown }>
let box: HTMLElement, close: () => void = () => {}, calls: Calls, answers: Record<string, unknown>
const React = req('react') as typeof import('react')
const NAV = { usePathname: () => '/staff/portal/messages', useRouter: () => ({ push: () => {}, replace: () => {} }) }
async function open(file: string, name: string, lang = 'en') {
  const out = await build({ stdin: { contents: `export { default as Page } from ${JSON.stringify(path.resolve(SRC, file))}; export * from ${JSON.stringify(path.resolve(SRC, file))}; export { WordsProvider } from '@/components/staff-app/words'`, resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'next', 'next/*'], alias: { '@': SRC }, logLevel: 'silent' })
  const Link = ({ href, children, ...p }: { href: string; children: unknown }) => React.createElement('a', { href, ...p }, children as never)
  const own = (id: string) => (id === 'next/navigation' ? NAV : id === 'next/link' ? { __esModule: true, default: Link } : req(id)), mod = { exports: {} as Record<string, unknown> }
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(own, mod, mod.exports)
  localStorage.setItem('aria-staff-lang', lang)
  const { createRoot } = req('react-dom/client') as typeof import('react-dom/client'), { act } = req('react-dom/test-utils') as { act: (f: () => Promise<void> | void) => Promise<void> }, root = createRoot(box)
  await act(async () => { root.render(React.createElement(mod.exports.WordsProvider as never, null, React.createElement(mod.exports[name] as never))) }); await act(async () => { await new Promise(r => setTimeout(r, 30)) })
  close = () => root.unmount()
  return { press: async (el: Element | null) => { expect(el, 'nothing to press').toBeTruthy(); await act(async () => { (el as HTMLElement).click(); await new Promise(r => setTimeout(r, 30)) }) } }
}
beforeEach(() => {
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="a"></div></body></html>', { url: 'http://localhost/staff/portal/messages' }), w = dom.window
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'HTMLElement', 'Node', 'CustomEvent', 'Event'] as const) vi.stubGlobal(k, k === 'window' ? w : (w as unknown as Record<string, unknown>)[k])
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'x', maxTouchPoints: 0 }); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); w.scrollTo = () => {}
  box = w.document.getElementById('a')!; calls = []; answers = {}
  vi.stubGlobal('fetch', async (url: string, o: { method?: string; body?: string } = {}) => {
    if (url.startsWith('/staff-words/')) return new Response(readFileSync(path.resolve(SRC, '../public', url.slice(1).split('?')[0]), 'utf8'), { status: 200 })
    const method = o.method ?? 'GET'; calls.push({ url, method, body: o.body ? JSON.parse(o.body) : null })
    const a = answers[method + ' ' + url] ?? answers[url]; if (a === undefined || a === 'fail') return new Response('{"error":"down"}', { status: 500 })
    return new Response(JSON.stringify(a), { status: 200 })
  })
})
afterEach(() => { close(); close = () => {}; vi.unstubAllGlobals() })
const q = (s: string) => box.querySelector(s), all = (s: string) => [...box.querySelectorAll(s)], text = () => box.textContent ?? '', button = (t: string) => all('button').find(b => b.textContent === t) ?? null

const thread = (key: string, o = {}) => ({ what: 'thread', id: key, at: '2026-12-26T01:00:00Z', new: 1, thread: { key, name: key === 'team' ? 'Everyone' : 'Sam T.', last: 'The fridge is fixed', last_from: 'Sam T.', at: '2026-12-26T01:00:00Z', unread: 1, must: 0 }, ...o })
const notice = { what: 'notice', id: 'n1', at: '2026-12-26T00:00:00Z', new: 1, kind: 'leave', title: 'Your leave', body: 'Your annual leave for Mon 4 Jan to Fri 8 Jan was approved.', url: '/staff/portal/leave', urgent: false, mark: 'n1' }
const inbox = (body = 'Always cut away from yourself.') => ({ me: 'me', owner: false, people: [], polls: [], language: null, mood: { ask: false, weeks: [] }, must: [{ id: 'p1', title: 'Knife safety', body, from: null, at: '2026-12-25T01:00:00Z', page: { v: 2, hash: 'h' } }], items: [thread('team'), notice], new: 3 })
const settings = { quiet: 'evenings', push: { key: null, devices: [] } }
describe('the inbox', () => {
  it('a must-read is only read by the tap, and the tap sends the page they were shown', async () => {
    answers = { '/api/staff/portal/inbox': inbox(), '/api/staff/portal/notices': settings, 'POST /api/staff/portal/handbook': { ok: true } }
    const { press } = await open('components/staff-app/Inbox.tsx', 'Inbox')
    expect(all('[data-testid="inbox-item"]').map(e => (e as HTMLElement).dataset.kind)).toEqual(['must_read', 'chat', 'notice']); expect(q('[data-testid="unread-count"]')?.getAttribute('data-count')).toBe('3')
    await press(q('[data-kind="must_read"]')); expect(calls.filter(c => c.method !== 'GET')).toEqual([])
    await press(q('[data-testid="must-read-done"]')); expect(calls.filter(c => c.method !== 'GET')).toEqual([{ url: '/api/staff/portal/handbook', method: 'POST', body: { id: 'p1', v: 2, hash: 'h' } }])
  })
  it('a long one has to be opened before it can be confirmed', async () => {
    answers = { '/api/staff/portal/inbox': inbox('Wear the glove. '.repeat(100) + 'The last line.'), '/api/staff/portal/notices': settings }
    const { press } = await open('components/staff-app/Inbox.tsx', 'Inbox'); expect(q('[data-testid="must-read-done"]')).toBeNull(); expect(text()).not.toContain('The last line.')
    await press(button('Read all of it')); expect(text()).toContain('The last line.'); expect(q('[data-testid="must-read-done"]')).toBeTruthy()
  })
  it('a failed read says so, with Try again, and never "no messages"', async () => {
    answers = { '/api/staff/portal/notices': settings }; const { press } = await open('components/staff-app/Inbox.tsx', 'Inbox'); expect(q('[data-testid="load-failed"]')?.textContent).toMatch(/could not be loaded/); expect(text()).not.toMatch(/No messages|Nothing new/)
    answers['/api/staff/portal/inbox'] = inbox(); await press(q('[data-testid="try-again"]')); expect(q('[data-testid="load-failed"]')).toBeNull()
  })
  it('in Hindi and in Arabic, none of the app’s own English is left, and Arabic runs from the right', async () => {
    answers = { '/api/staff/portal/inbox': inbox(), '/api/staff/portal/notices': settings }
    for (const [l, dir] of [['hi', 'ltr'], ['ar', 'rtl'], ['ne', 'ltr']]) {
      await open('components/staff-app/Inbox.tsx', 'Inbox', l); expect([document.documentElement.lang, document.documentElement.dir]).toEqual([l, dir])
      const left = [...box.querySelectorAll('*')].filter(e => !e.closest('[translate="no"]')).flatMap(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent ?? '').concat(e.getAttribute('aria-label') ?? '')).filter(t => /[A-Za-z]{3}/.test(t)); expect(left, l).toEqual([])
      close(); close = () => {}; box.innerHTML = ''
    }
  })
})

const ALL = ['details', 'leave', 'availability', 'ask', 'papers', 'handbook', 'recipes', 'documents', 'checkins', 'training', 'messages'].map(x => '/staff/portal/' + x).concat('/staff/payslips').sort()
const used = (v: boolean, o = {}) => ({ used: { papers: v, recipes: v, documents: v, handbook: v, checkins: v, training: v, pin: v, ...o } }), hrefs = () => all('a[href]').map(a => a.getAttribute('href')!).sort()
describe('More', () => {
  it('a new shop sees what everyone uses; the rest is one tap away and nothing is gone', async () => {
    answers = { '/api/staff/portal/more': used(false, { recipes: true }), '/api/staff/manage': { permissions: [] } }
    const { press } = await open('app/staff/portal/more/page.tsx', 'Page'); expect(hrefs()).toHaveLength(7); expect(hrefs()).toContain('/staff/portal/recipes'); expect(hrefs()).not.toContain('/staff/portal/training'); expect(text()).not.toContain('Tablet PIN')
    await press(q('[data-everything-else]')); expect(hrefs()).toEqual(ALL); expect(text()).toContain('Tablet PIN')
  })
  it('when it could not be checked, every page is in view and it says so', async () => {
    answers = { '/api/staff/manage': { permissions: ['roster'] } }; await open('app/staff/portal/more/page.tsx', 'Page'); expect(hrefs()).toEqual([...ALL, '/staff/manage'].sort()); expect(q('[data-testid="load-failed"]')).toBeTruthy()
  })
  it('offers the languages in a box with a name, and keeps the choice', async () => {
    answers = { '/api/staff/portal/more': used(true), '/api/staff/manage': { permissions: [] } }; await open('app/staff/portal/more/page.tsx', 'Page')
    const s = q('select[data-testid="language"]') as HTMLSelectElement; expect([...s.options].map(o => o.value)).toEqual(['en', 'zh', 'hi', 'vi', 'ar', 'ne']); expect(s.getAttribute('aria-label')).toBe('Language')
  })
})

describe('Training and My roster', () => {
  it('a course says how far along it is in words, never the stored word', async () => {
    const e = (id: string, status: string) => ({ id, course_id: id, status, progress_pct: 0, due_at: null, completed_at: null, certified: false, total_lessons: 1, training_courses: { title: 'Course ' + id, description: null, tier: null, est_minutes: null } })
    answers = { '/api/staff/portal/training': { enrolments: [e('a', 'assigned'), e('b', 'in_progress'), e('c', 'complete')] } }; await open('app/staff/portal/training/page.tsx', 'Page')
    for (const w of ['Not started', 'Started', 'Finished']) expect(text()).toContain(w); for (const raw of ['assigned', 'in_progress', 'complete']) expect(all('span').map(x => x.textContent)).not.toContain(raw)
  })
  it('a day cell has the short time, and the whole one for a screen reader', async () => {
    const shift = { week_start: '2026-12-21', shift_id: 's', start_time: '2026-12-21T08:00:00', end_time: '2026-12-21T16:06:00', hours: 7.6, tasks: [], can_answer: false }, days = Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-${21 + i}`, kind: i ? 'off' : 'work', also: [], shift_ids: i ? [] : ['s'] }))
    answers = { '/api/staff/portal/schedule?view=roster': { now: '2026-12-21T00:00:00Z', timezone: 'Australia/Melbourne', today: '2026-12-21', monday: '2026-12-21', weeks: [{ monday: '2026-12-21', out: true, hours: 7.6, days }], shifts: [shift], with: {}, asks: [] } }; await open('app/staff/portal/schedule/page.tsx', 'Page')
    const cell = q('[data-testid="day-cell"]')!; expect(cell.textContent).toBe('Mon218a4:06p'); expect(cell.getAttribute('aria-label')).toContain('8 am to 4:06 pm'); expect(text()).not.toMatch(/\d\d:\d\d(?! ?[ap])/)
  })
})

const MINE = [...['ask', 'chat', 'checkins', 'details', 'documents', 'handbook', 'messages', 'more', 'papers', 'recipes', 'training', 'wallet'].map(x => `app/staff/portal/${x}/page.tsx`), 'app/staff/manage/page.tsx', 'app/staff/login/page.tsx', 'app/staff/reset-password/page.tsx', ...['Chat', 'Inbox', 'Install', 'Notices', 'Papers', 'Wallet'].map(x => `components/staff-app/${x}.tsx`)]
describe('every page of the lane, read as written', () => {
  it.each(MINE)('%s: text sizes grow with the phone and start at 14; none of the old colours', f => {
    const s = readFileSync(path.resolve(SRC, f), 'utf8'); expect(s.match(/fontSize: \d/g), 'a size in px').toBeNull(); for (const m of s.matchAll(/fs\((\d+(?:\.\d+)?)\)/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(14)
    expect(s.match(/#(9fb0a6|5d6e66|b3302f|8a9a91)/gi), 'an old colour').toBeNull()
  })
  it('the pages in five languages have no words of ours written straight into them', () => {
    for (const f of ['components/staff-app/Inbox.tsx', 'components/staff-app/Wallet.tsx', 'components/staff-app/Notices.tsx', 'app/staff/portal/more/page.tsx', 'app/staff/portal/wallet/page.tsx']) {
      const s = readFileSync(path.resolve(SRC, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ''); expect(s.match(/>\s*[A-Z][a-z]+ [a-z]+[^<>{}=;]*</g), f).toBeNull(); expect(s.match(/(?:title|text|label|aria-label|what|sub)="[A-Z][^"]*"/g), f).toBeNull()
    }
  })
})
