/**
 * TEAM-8 — the staff app's shared pieces as they are drawn (compiled with esbuild; this vitest cannot parse .tsx).
 * MUTATION CHECKS (each red): a text size said in px; the word taken off a day; "Try again" taken off a failed read; a tap target under 44; a colour pair changed
 * to today's old grey (#9fb0a6); the time limit taken off `send`.
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import { build } from 'esbuild'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { contrast } from '@/lib/staff/schedule-look'
import { NO_ANSWER } from '@/lib/staff/timed-fetch'

type Ui = typeof import('./ui')
let ui: Ui, html: (name: keyof Ui, props?: Record<string, unknown>, ...kids: unknown[]) => string
const words = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim()
beforeAll(async () => {
  const out = await build({ entryPoints: [path.resolve(__dirname, 'ui.tsx')], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react/jsx-runtime', 'next', 'next/*'], alias: { '@': path.resolve(__dirname, '../..') }, logLevel: 'silent' })
  const req = createRequire(path.resolve('package.json')), mod = { exports: {} as Record<string, unknown> }; new Function('require', 'module', 'exports', out.outputFiles[0].text)(req, mod, mod.exports)
  ui = mod.exports as unknown as Ui; const { createElement } = req('react') as typeof import('react'), { renderToStaticMarkup } = req('react-dom/server') as typeof import('react-dom/server')
  html = (name, props = {}, ...kids) => renderToStaticMarkup(createElement(ui[name] as never, props as never, ...(kids as never[])))
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
const nothing = () => {}
const DAYS = [{ date: '2027-01-04', kind: 'work', word: 'Work' }, { date: '2027-01-05', kind: 'leave', word: 'Leave' }, { date: '2027-01-06', kind: 'cant', word: "Can't" }, { date: '2027-01-07', kind: 'off', word: 'Off' }]
const all = () => [html('PageTop', { title: 'Leave', sub: 'Ask for time off' }), html('Title', {}, 'Coming up'), html('Rows', {}, 'x'), html('Row', { title: 'My details', sub: 'Phone and bank', href: '/x' }), html('Row', { title: 'Open', onClick: nothing }), html('ShiftBar', { start: '2027-01-04T09:00:00', end: '2027-01-04T17:00:00', area: 'Deli' }), html('DayStrip', { days: DAYS, onPick: nothing }), html('Btn', {}, 'Save'), html('LinkBtn', { href: '/x' }, 'Go'), html('Note', {}, 'No'), html('Failed', { what: 'Your shifts', onTry: nothing }), html('Empty', { title: 'Nothing yet' }, 'Soon'), html('Sheet', { title: 'A sheet', onClose: nothing }, 'x'), html('Label', { text: 'Name' }, 'x')]

describe('the shared pieces of the staff app', () => {
  it('every text size grows with the phone, and none is under 14', () => {
    for (const h of all()) for (const m of h.matchAll(/font-size:([^;"]+)/g)) { if (m[1] === '18px') continue /* the cross that closes a sheet */; expect(m[1], h.slice(0, 80)).toMatch(/rem$/); expect(parseFloat(m[1]) * 16, h.slice(0, 80)).toBeGreaterThanOrEqual(14) }
  })
  it('everything to press is 44 high or more', () => {
    for (const h of all()) for (const m of h.matchAll(/<(button|a) [^>]*style="([^"]*)"/g)) expect(Number(/(?:min-height|;height|^height):(\d+)px/.exec(m[2])?.[1] ?? 0), m[0].slice(0, 120)).toBeGreaterThanOrEqual(44)
  })
  it('words on every ground used are 4.5 to 1 or better', () => {
    const { T } = ui; for (const [w, g] of [['ink', 'bg'], ['ink', 'card'], ['ink', 'up'], ['muted', 'bg'], ['muted', 'card'], ['muted', 'up'], ['deep', 'card'], ['deep', 'bg'], ['deep', 'tint'], ['amber', 'amberTint'], ['amber', 'card'], ['red', 'redTint'], ['red', 'card'], ['leaveInk', 'leave']] as const) expect(contrast(T[w], T[g]), `${w} on ${g}`).toBeGreaterThanOrEqual(4.5)
    expect(contrast('#ffffff', ui.T.shift)).toBeGreaterThanOrEqual(4.5); expect(contrast('#ffffff', ui.T.deep)).toBeGreaterThanOrEqual(4.5)
  })
  it('a heading inside a page starts where the page title does', () => { const side = (h: string) => /margin:([^;"]+)/.exec(h)![1].split(' ')[1]; expect(side(html('Title', {}, 'Coming up'))).toBe('0') })
  it('a day says what it is in a word, and each kind has its own shape', () => {
    const h = html('DayStrip', { days: DAYS }); expect(words(h)).toBe("Mon 4 Work Tue 5 Leave Wed 6 Can't Thu 7 Off")
    const shapes = [...h.matchAll(/data-kind="\w+" style="([^"]*)"/g)].map(m => m[1].replace(/color:[^;]+;?/g, '').replace(/background:#[^;]+/g, 'solid')); expect(new Set(shapes).size).toBe(4)
    expect(h).toContain('aria-label="Monday 4 January, Work"')
  })
  it('a shift reads like the roster, and one taken away is not a solid block', () => {
    expect(words(html('ShiftBar', { start: '2027-01-04T09:00:00', end: '2027-01-04T17:06:00', area: 'Deli' }))).toMatch(/^9 am to 5:06 pm Deli$/); expect(html('ShiftBar', { start: '2027-01-04T09:00:00', end: '2027-01-04T17:00:00', off: 'Removed' })).toContain('dashed')
  })
  it('a failed read says so and offers another go; it never looks like nothing', () => { const h = html('Failed', { what: 'Your shifts', onTry: nothing }); expect(words(h)).toContain('Your shifts could not be loaded.'); expect(h).toMatch(/<button[^>]*>Try again<\/button>/); expect(h).toContain('role="alert"') })
  it('a save with no answer gives up inside 12 seconds and says so', async () => {
    // Changed when the two lanes met: send now waits through timed-fetch.ts, whose sentence also says the save may have arrived.
    vi.useFakeTimers()
    try {
      vi.stubGlobal('fetch', (_u: string, o: RequestInit) => new Promise((_r, no) => o.signal!.addEventListener('abort', () => no(new Error('aborted')))))
      let r: { ok: boolean; error: string } | null = null; void ui.send('/api/staff/portal/x', 'POST', {}).then(x => { r = x })
      await vi.advanceTimersByTimeAsync(11_900); expect(r).toBeNull(); await vi.advanceTimersByTimeAsync(200); expect(r).toMatchObject({ ok: false, error: NO_ANSWER })
    } finally { vi.useRealTimers() }
  })
  it('words put straight into a card or a sheet are in the card’s own dark ink, not whatever is round it', () => {
    for (const [name, props] of [['Card', {}], ['Sheet', { title: 'T', onClose: () => {} }]] as const) { const h = html(name, props, 'plain words'); expect(h, name).toMatch(new RegExp(`style="background:${ui.T.card};color:${ui.T.ink}`)) }
  })
})
