// TEAM-7 — the whole Team section wears one look. A colour typed straight into a page would stay dark on light paper (or light on dark), so every word
// and every ground goes through a name, with the old dark colour as its fallback: color: 'var(--text-primary, #E8EDE7)'.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FAB_ROOM, keptLook, leavesRoom, LOOKS, ownInk, roomCss, teamCss, teamVars, tint } from './schedule-look'

const ROOTS = ['src/app/dashboard/staff', 'src/components/staff']
const walk = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) && !/\.test\./.test(n) ? [p.replace(/\\/g, '/')] : [] })
const files = ROOTS.flatMap(walk)

/** White paper in both looks, on purpose: a printed payslip, the box a signature is drawn in, the public job pages. Also used where no look is set. */
const PAPER = ['src/components/staff/PayslipBody.tsx', 'src/components/staff/SignaturePad.tsx', 'src/components/staff/public-ui.tsx']
/** Being changed by somebody else on 25 Dec 2026. THIS LIST MAY ONLY SHRINK: take a file off when it is done; never add one. */
const NOT_YET = [
  'src/app/dashboard/staff/roster/page.tsx',
  'src/components/staff/DayLine.tsx',
  'src/components/staff/PhoneDay.tsx',
  'src/components/staff/RosterBar.tsx',
  'src/components/staff/RosterStrip.tsx',
  'src/components/staff/Schedule.tsx',
  'src/components/staff/WeekGrid.tsx',
  'src/components/staff/grid-bits.tsx',
]
const MOST = 8

/** Lines, shadows and tick boxes are free: they are seen on both. Words, grounds and anything with no name in front of it are not. */
const FREE = /^(border\w*|outline\w*|boxShadow|textShadow|accentColor|stroke)$/
/** Colours a person is given and that are saved with them. They are data, not the look. */
const DATA = /const (AVATAR_)?COLORS = \[|staff_color: |start_date: '', color: /
/** Always paper: a pay slip (or a print) shown inside a page is black on white in both looks, because that is how it comes out. Only these exact pairs, ground and words together. */
const ALWAYS_PAPER = /background: '#fff', color: '#1F2A24'|color:#000!important;background:#fff!important;border-color:#bbb!important/g
function stripVars(l: string): string {
  let out = l
  for (let i = out.indexOf('var(--'); i >= 0; i = out.indexOf('var(--')) { let d = 0, j = i + 3; do { if (out[j] === '(') d++; if (out[j] === ')') d--; j++ } while (d > 0 && j < out.length); out = out.slice(0, i) + 'NAMED' + out.slice(j) }
  return out
}
export function hardColours(src: string): string[] {
  return src.split('\n').flatMap((raw, n) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(raw) || DATA.test(raw)) return []
    const l = stripVars(raw.replace(ALWAYS_PAPER, '')).replace(/\/\*.*?\*\//g, ''), bad: string[] = []
    for (const m of l.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g)) {
      const key = [...l.slice(0, m.index).matchAll(/\b([a-zA-Z]+)\s*[:=]\s*(?=[^=:])/g)].pop()?.[1] ?? ''
      if (/^rgba\(0, ?0, ?0/.test(m[0]) || FREE.test(key) || /(\d(\.5)?px (solid|dashed|dotted|double) |0 0 \d+px )$/.test(l.slice(0, m.index)) || /gradient\($|gradient\(\d+deg, $/.test(l.slice(0, m.index)) && m[0].startsWith('rgba(127,127,127')) continue
      bad.push(`${n + 1}: ${m[0]}`)
    }
    for (const m of l.matchAll(/\b(?:text|bg)-(?:white|black|(?:gray|zinc|slate|stone|neutral|red|orange|green|emerald|teal|cyan|sky|amber|yellow|lime|blue|indigo|violet|purple|pink|rose)-\d+)\b/g)) bad.push(`${n + 1}: ${m[0]}`)
    return bad
  })
}

describe('no Team page types a colour in', () => {
  for (const f of files) if (!PAPER.includes(f) && !NOT_YET.includes(f)) it(f.replace(/^src\//, ''), () => { expect(hardColours(readFileSync(f, 'utf8'))).toEqual([]) })
  it('the list of files still to do only shrinks', () => { expect(NOT_YET.length).toBeLessThanOrEqual(MOST); expect(new Set(NOT_YET).size).toBe(NOT_YET.length) })
  it('the scan sees what it is for, and lets a named colour by', () => {
    expect(hardColours("<p style={{ color: '#E8EDE7' }}>")).toHaveLength(1)
    expect(hardColours("<p style={{ background: on ? 'rgba(255,255,255,0.05)' : 'var(--team-up, rgba(1,2,3,.4))' }}>")).toHaveLength(1)
    expect(hardColours('<p className="text-white bg-red-500/20">')).toHaveLength(2)
    expect(hardColours("<p style={{ color: 'var(--text-primary, #E8EDE7)', border: '1px solid rgba(255,255,255,.28)' }}>")).toEqual([])
  })
  it('a pay slip on paper is let by, and nothing else white is', () => {
    expect(hardColours("<div style={{ background: '#fff', color: '#1F2A24', padding: 14 }}>")).toEqual([]); expect(hardColours("<div style={{ background: '#fff', padding: 14 }}>")).toHaveLength(1)
  })
  it('a name of the section always has the old colour beside it: dark sets none of them', () => {
    const bare = files.filter(f => !NOT_YET.includes(f)).flatMap(f => (readFileSync(f, 'utf8').match(/var\(--team-[a-z-]+\s*\)/g) ?? []).map(x => `${f} ${x}`)); expect(bare).toEqual([])
  })
  it('every name used is one the look sets', () => {
    const known = new Set(Object.keys(teamVars(LOOKS.board))), used = files.flatMap(f => readFileSync(f, 'utf8').match(/--team-[a-z-]+/g) ?? []); expect([...new Set(used)].filter(x => !known.has(x))).toEqual([])
  })
})

describe('the switch', () => {
  const kept = new Map<string, string>()
  beforeEach(() => { kept.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null }) })
  it('light unless the owner chose the dark roster; a broken value is light', () => {
    expect(keptLook()).toBe('board'); kept.set('aria.roster.look', '{"look":"dark","roomy":true}'); expect(keptLook()).toBe('dark')
    for (const x of ['{', 'null', '"dark"', '{"look":"board"}']) { kept.set('aria.roster.look', x); expect(keptLook()).toBe('board') }
  })
  it('dark sets nothing, so it is what it was', () => { expect(teamCss()).not.toContain('"dark"') })
  it('the names stay inside the section: never on the page, the menu or the floating buttons', () => {
    const css = teamCss(); expect(css).not.toMatch(/:root|(^|[,}])\s*(html|body)\s*[{,]/); expect(css).toContain('body:has([data-team-look="board"])>.team-sheet')
  })
  it('the section is wrapped once, menu and page together', () => { expect(readFileSync('src/app/dashboard/staff/layout.tsx', 'utf8')).toContain('<TeamLook><TeamNav />{children}</TeamLook>') })
  it('a tint works for a name, and own colours stay as picked on dark', () => { expect(tint('var(--x, #fff)', 20)).toBe('color-mix(in srgb, var(--x, #fff) 20%, transparent)'); expect(ownInk('#abc')).toContain('var(--team-own, 100%)') })
})

describe('nothing to press sits under the floating buttons', () => {
  it('the room is as wide as the buttons, by their own numbers', () => {
    const size = (f: string) => { const t = readFileSync(f, 'utf8'); const n = (k: string) => Number(new RegExp(`${k}: (\\d+)`).exec(t.slice(t.indexOf("position: 'fixed'")))![1]); return n('right') + n('width') }
    const need = Math.max(size('src/components/AriaFloatingButton.tsx'), size('src/components/aria/AriaBrainPanel.tsx')); expect(need).toBeGreaterThan(60); expect(FAB_ROOM + 16).toBeGreaterThanOrEqual(need)
  })
  it('every Team page but the roster, which leaves its own; not on a phone, and the menu keeps its width', () => {
    for (const p of ['', '/timecard', '/timesheets', '/leave', '/payroll/x']) expect(leavesRoom('/dashboard/staff' + p)).toBe(true)
    expect(leavesRoom('/dashboard/staff/roster')).toBe(false); expect(roomCss()).toMatch(/^@media \(min-width:641px\)/); expect(roomCss()).toContain('.team-nav{margin-right:-')
  })
})

describe('under the dashboard looks (Simple and Focus)', () => {
  const focus = readFileSync('src/styles/look-next.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  it('the section keeps its own colours: the Focus painter and its word rules pass over it', () => {
    expect(readFileSync('src/components/staff/TeamLook.tsx', 'utf8')).toContain('<div data-own data-team-look={look}')
    expect(readFileSync('src/lib/ui/look-paint.ts', 'utf8')).toContain(`el.closest('[data-own]:not([data-own="self"])')`)
  })
  it('the two Focus rules aimed at shifts and at rows of buttons on a phone are for pages without a look of their own', () => {
    const rules = focus.split('}').filter(r => r.includes('button[data-shift]') || r.includes('nth-child(4)')); expect(rules).toHaveLength(3)
    for (const r of rules) expect(r).toMatch(/:where\(:not\(.*\[data-own\] \*\)\)/)
  })
  it('every Focus name its general rules still use here is given the paper value', () => {
    const vars = teamVars(LOOKS.board), general = focus.split('}').filter(r => /html\[data-look="next"\]\)? .*(input|:focus-visible|\.text-(red|amber|purple|green))/.test(r) && !/data-nx|nx-bar|fab/.test(r))
    const used = [...new Set(general.flatMap(r => r.slice(r.indexOf('{')).match(/var\(--(nx-|bg-input)[a-z-]*/g) ?? []).map(x => x.slice(4)))].filter(x => x !== '--nx-sans'); expect(used.length).toBeGreaterThan(4); expect(used.filter(x => !(x in vars))).toEqual([])
  })
  it('in Focus the last row can be scrolled clear of the button that sits further in', () => { expect(roomCss()).toContain('html[data-look="next"] [data-team-room]{padding-bottom:96px}') })
})
