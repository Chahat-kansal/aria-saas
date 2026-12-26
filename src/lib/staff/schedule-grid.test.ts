// TEAM-7 — the week grid's sums and words, the look's contrast, and the difference column.
import { describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { barWords, openFit, openMore, openWidth, cellState, chipTimes, chipWords, daysBetween, GRID, usualArea, holidayOf, initials, rowsThatFit, statusOf, stripCounts, weekWords, wordWidth } from './schedule-grid'
import { contrast, LOOKS, PAIRS, readLook, stripeOf } from './schedule-look'
import { intoSight } from './schedule-grid'
import type { ShiftEntry } from './roster'
import { carryOver, inOneArea, moved, othersChanged, sameWeek, stamped } from './schedule-moves'
import { peopleWords, diffOf, diffWords, scheduleRows, VIEW, EVERYONE, COLS } from './schedule-rows'
import type { LinePerson } from './dayline-load'

const s = (a: string, z: string, zd = '2026-12-21') => ({ start_time: `2026-12-21T${a}:00`, end_time: `${zd}T${z}:00` })

describe('the laptop week holds 20 people', () => {
  // 1366x768 with the app's own bars above: the roster area is 660px tall (measured 25 Dec 2026 on the 35-person shop).
  it('20 compact rows fit in 660px with the tool row, day row, open-shifts row and strip', () => { expect(rowsThatFit(660, GRID.compact)).toBeGreaterThanOrEqual(20) })
  it('the old 52px row held far fewer, and roomy rows are the owner’s choice', () => { expect(rowsThatFit(660, 52)).toBeLessThan(12); expect(rowsThatFit(660, GRID.roomy)).toBeLessThan(20) })
  it('the fixed heights are the frozen ones', () => { expect([GRID.bar, GRID.head, GRID.strip, GRID.roomy]).toEqual([44, 28, 32, 44]) })
})

describe('what a chip says', () => {
  it('an ordinary day shift is 7-4 when tight and in full when there is room', () => {
    expect(chipTimes(s('07:00', '16:00'))).toEqual(['7 am to 4 pm', '7-4'])
    expect(chipWords(s('07:00', '16:00'), 40, 'Deli').time).toBe('7-4')
    expect(chipWords(s('07:00', '16:00'), 110, 'Deli')).toEqual({ time: '7 am to 4 pm', extra: null })
    expect(chipWords(s('07:00', '16:00'), 150, 'Deli')).toEqual({ time: '7 am to 4 pm', extra: 'Deli' })
  })
  it('minutes are never dropped', () => { expect(chipTimes(s('07:30', '15:15'))[1]).toBe('7:30-3:15') })
  it('a night shift keeps a letter on each end, so 9p-5a is never read as nine to five', () => {
    expect(chipTimes(s('21:00', '05:00', '2026-12-22'))[1]).toBe('9p-5a')
    expect(chipTimes(s('13:00', '21:00'))[1]).toBe('1p-9p')
    expect(chipTimes(s('05:00', '11:00'))[1]).toBe('5a-11a')
  })
  it('a longer word needs more room', () => { expect(wordWidth('7 am to 4 pm')).toBeGreaterThan(wordWidth('7-4')) })
  it('initials', () => { expect(initials('Dimitrios Konstantinou')).toBe('DK'); expect(initials('Ana')).toBe('A'); expect(initials('  ')).toBe('') })
})

describe('what a day is before a shift is on it', () => {
  const away = [{ staff_id: 'a', from: '2026-12-22', to: '2026-12-23', word: 'On leave', asked: false }, { staff_id: 'b', from: '2026-12-22', to: '2026-12-22', word: 'On leave', asked: true }, { staff_id: 'c', from: '2026-12-22', to: '2026-12-22', word: 'On leave', asked: false, part: { from: '09:00', to: '13:00' } }]
  const cant = [{ staff_member_id: 'd', day_of_week: 2, available: false, specific_date: null, unavailable_from: null, unavailable_until: null }, { staff_member_id: 'e', day_of_week: 2, available: false, specific_date: null, unavailable_from: '15:00', unavailable_until: '23:59' }] as never
  // TEAM-7 (4) — was one kind per day. A day can be leave AND a day they can't work (bar 5 looks for both), so the two are kept apart now.
  it('leave, asked for leave, part of a day, can’t work, and free are each their own, and a day can be two of them', () => {
    expect(cellState('a', '2026-12-22', away, cant)).toEqual({ leave: { word: 'Leave', asked: false, part: false }, cant: null })
    expect(cellState('b', '2026-12-22', away, cant).leave).toEqual({ word: 'Asked for leave', asked: true, part: false })
    expect(cellState('c', '2026-12-22', away, cant).leave).toEqual({ word: 'Leave 9a-1p', asked: false, part: true })
    expect(cellState('d', '2026-12-22', away, cant)).toEqual({ leave: null, cant: { word: 'Can’t work', full: 'Can’t work', whole: true } })
    // TEAM-8 — "3p" was not clear enough, and "Until" alone did not say which side of it they can work: the hover, the phone and a screen reader get the whole sentence.
    expect(cellState('e', '2026-12-22', away, cant).cant).toEqual({ word: 'Until 3 pm', full: 'Can’t work from 3 pm', whole: false })
    const some = (from: string | null, until: string | null) => cellState('z', '2026-12-22', [], [{ staff_member_id: 'z', day_of_week: 2, unavailable_from: from, unavailable_until: until } as never]).cant; expect(some('00:00', '15:30')).toMatchObject({ word: 'From 3:30 pm', full: 'Can’t work until 3:30 pm' }); expect(some('09:00', '12:00')).toMatchObject({ word: 'Not 9 am-12 pm', full: 'Can’t work 9 am to 12 pm' }); expect(some('17:00', null)).toMatchObject({ word: 'Until 5 pm', full: 'Can’t work from 5 pm' })
    expect(cellState('a', '2026-12-24', away, cant)).toEqual({ leave: null, cant: null })
    expect(cellState('d', '2026-12-22', [{ ...away[0], staff_id: 'd' }], cant)).toMatchObject({ leave: { word: 'Leave' }, cant: { whole: true } })
  })
  it('a public holiday is named from the day line; a closed day is not a holiday', () => {
    expect(holidayOf({ date: 'x', hours: null, why: null, closed: 'Christmas Day. Aria does not know if you are opening.' })).toBe('Christmas Day')
    expect(holidayOf({ date: 'x', hours: null, why: null, closed: 'Your opening hours say you are closed.' })).toBeNull()
    expect(holidayOf({ date: 'x', hours: null, why: null, closed: 'No opening hours are saved for this day, so what it needs is unknown.' })).toBeNull()
    expect(holidayOf(undefined)).toBeNull()
  })
})

describe('seven days fit at 1366', () => {
  // The roster area is 1,146px wide with the app's menu open. A scroll bar takes up to 16.
  it('name, four columns, seven days and the clear strip on the right add up to less', () => { const left = GRID.name + VIEW.cols.reduce((t, c) => t + COLS[c].slim, 0); expect(left + 7 * GRID.day + GRID.rail).toBeLessThanOrEqual(1146 - 16) })
})
describe('small helpers', () => {
  const days = ['a', 'b', 'c', 'd']
  it('days between two cells, either way', () => { expect(daysBetween(days, 'b', 'd')).toEqual(['b', 'c', 'd']); expect(daysBetween(days, 'd', 'b')).toEqual(['b', 'c', 'd']); expect(daysBetween(days, 'b', 'b')).toEqual(['b']); expect(daysBetween(days, 'b', 'x')).toEqual([]) })
  it('a person’s usual area is the one they are in most', () => { const s = (a: string | null) => ({ staff_member_id: 'p', area_id: a }); expect(usualArea('p', [s('x'), s('y'), s('y'), s(null)])).toBe('y'); expect(usualArea('q', [s('x')])).toBeNull() })
})
describe('the strip and the one status button', () => {
  const base = { week: '2026-12-21', shifts: [{ id: '1' }, { id: '2' }], open: [{ id: 'o', start: '2026-12-22T10:00:00', end: '2026-12-22T16:00:00', role: null, asked: 0 }, { id: 'p', start: '2026-12-29T10:00:00', end: '2026-12-29T16:00:00', role: null, asked: 0 }], away: [{ staff_id: 'a', from: '2026-12-20', to: '2026-12-22', word: 'On leave', asked: false }, { staff_id: 'a', from: '2026-12-26', to: '2026-12-26', word: 'On leave', asked: false }, { staff_id: 'b', from: '2026-12-22', to: '2026-12-22', word: 'On leave', asked: true }], breaches: [{ shift_id: '1', staff_member_id: 'a' }], shortStretches: 3 }
  it('counts this week only, and people on leave once', () => { expect(stripCounts({ ...base, published: false, waiting: false, dirty: false })).toEqual({ open: 1, unseen: 2, bad: 1, leave: 1, short: 3 }) })
  it('a published week with nothing changed has nothing unseen; with changes the number is not known here, and is not made up', () => {
    expect(stripCounts({ ...base, published: true, waiting: false, dirty: false }).unseen).toBe(0)
    expect(stripCounts({ ...base, published: true, waiting: true, dirty: false }).unseen).toBeNull()
    expect(stripCounts({ ...base, published: true, waiting: false, dirty: true }).unseen).toBeNull()
  })
  const st = (x: Partial<Parameters<typeof statusOf>[0]>) => statusOf({ dirty: false, published: false, waiting: false, saved: true, count: 12, saving: false, publishing: false, ...x })
  it('says what a press will do', () => {
    expect(st({})).toMatchObject({ label: 'Publish 12 shifts', does: 'publish' })
    expect(st({ count: 1 }).label).toBe('Publish 1 shift')
    expect(st({ dirty: true })).toMatchObject({ label: 'Save draft', does: 'save' })
    expect(st({ published: true })).toMatchObject({ label: 'All published', does: 'none' })
    expect(st({ published: true, waiting: true })).toMatchObject({ label: 'Publish changes', does: 'publish' })
    expect(st({ count: 0 }).does).toBe('none')
    expect(st({ saving: true }).does).toBe('none')
  })
  it('keeps the sentence the old header said', () => { expect(st({ published: true }).said).toBe('Published. Your staff can see this week.'); expect(st({ saved: false, dirty: true }).said).toBe('Draft. Nothing is saved for this week yet. You have changes that are not saved.') })
  it('week words', () => { expect(weekWords('2026-12-21')).toBe('21 to 27 Dec'); expect(weekWords('2026-12-28')).toBe('28 Dec to 3 Jan') })
})

describe('the look', () => {
  for (const look of ['board', 'dark'] as const) for (const p of PAIRS) it(`${look}: ${p.what} is at least ${p.least} to 1`, () => { expect(contrast(p.words(LOOKS[look]), p.on(LOOKS[look]))).toBeGreaterThanOrEqual(p.least) })
  it('board is the frozen palette', () => { const b = LOOKS.board; expect([b.paper, b.line, b.text, b.muted, b.free, b.offB, b.offA, b.leave, b.shift]).toEqual(['#FBFAF6', '#E4E1D8', '#1C2620', '#5D6B63', '#DDF0E3', '#ECEAE3', '#DAD7CD', '#FAE3B8', '#2D5240']) })
  it('an area keeps its stripe; no area has none', () => { expect(stripeOf('b', ['a', 'b'], LOOKS.board)).toBe(LOOKS.board.stripes[1]); expect(stripeOf(null, ['a'], LOOKS.board)).toBeNull(); expect(stripeOf('zz', ['a'], LOOKS.board)).toBeNull() })
  it('board unless dark was chosen', () => { expect(readLook('dark')).toBe('dark'); expect(readLook(undefined)).toBe('board'); expect(readLook('x')).toBe('board') })
})

describe('the difference column', () => {
  it('rostered less agreed, and against wanted hours when nothing was agreed', () => {
    expect(diffOf(30, 38, null)).toBe(-8); expect(diffOf(40.5, 38, null)).toBe(2.5); expect(diffOf(38, 38, null)).toBe(0)
    expect(diffOf(10, null, { min: 15, max: 25 })).toBe(-5); expect(diffOf(30, null, { min: 15, max: 25 })).toBe(5); expect(diffOf(20, null, { min: 15, max: 25 })).toBe(0)
    expect(diffOf(20, null, null)).toBeNull(); expect(diffOf(20, null, { min: null, max: null })).toBeNull()
  })
  it('is said with its sign, and blank when there is nothing to compare', () => { expect([diffWords(2.5), diffWords(-8), diffWords(0), diffWords(null)]).toEqual(['+2.5', '-8', '0', '']) })
  const who = (id: string, agreed: number | null): LinePerson => ({ id, name: id, first: id, job: 'Crew', color: null, agreed, type: null, wants: null, they_said: null, elsewhere_hours: 0 })
  const sh = (id: string, staff: string, a: string, z: string) => ({ id, staff_member_id: staff, start_time: `2026-12-21T${a}:00`, end_time: `2026-12-21T${z}:00`, break_minutes: 0 })
  const run = (down: boolean) => scheduleRows({ people: [who('ana', 4), who('ben', 10), who('cas', null)], week: '2026-12-21', shifts: [sh('1', 'ana', '09:00', '15:00'), sh('2', 'ben', '09:00', '13:00'), sh('3', 'cas', '09:00', '13:00')], shown: ['2026-12-21'], view: { ...VIEW, sort: 'diff', down }, pick: EVERYONE, areas: [] }).rows
  it('sorts by it in one go, furthest under first, and people with nothing agreed last', () => {
    expect(run(false).map(r => [r.p.id, r.cells.diff])).toEqual([['ben', '-6'], ['ana', '+2'], ['cas', '']])
    expect(run(true)[1].p.id).toBe('ana')
  })
  it('the week opens with hours, agreed, difference and area beside the name', () => { expect(VIEW.cols).toEqual(['hours', 'agreed', 'diff', 'area']); expect(COLS.diff.say).toBe('difference') })
})

/** The component as the browser gets it, drawn to HTML: the same way schedule.test.ts draws the four weeks. */
async function draw(file: string, props: Record<string, unknown>): Promise<string> {
  const out = await build({ entryPoints: [path.resolve(file)], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime'], alias: { '@': path.resolve('src') }, logLevel: 'silent' })
  const m = { exports: {} as Record<string, never> }; new Function('require', 'module', 'exports', out.outputFiles[0].text)(createRequire(path.resolve('package.json')), m, m.exports)
  const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server')
  return renderToStaticMarkup(createElement(m.exports.default, props))
}
describe('the week grid, drawn with 35 people', () => {
  const W = '2026-12-21', days = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(W + 'T12:00:00Z') + i * 86400000).toISOString().slice(0, 10))
  const people: LinePerson[] = Array.from({ length: 35 }, (_, i) => ({ id: 'p' + i, name: `Person${i} Longsurname${i}`, first: 'Person' + i, job: 'Crew', color: null, agreed: i % 3 ? 38 : null, type: null, wants: null, they_said: null, elsewhere_hours: 0 }))
  const shifts = people.flatMap((p, i) => [0, 1, 2, 3].map(n => ({ id: `s${i}-${n}`, staff_member_id: p.id, staff_name: p.name, staff_color: '#7FB897', outlet_id: null, area_id: i % 2 ? 'a1' : null, area_name: i % 2 ? 'Deli' : null, role: 'Crew', start_time: `${days[n]}T07:00:00`, end_time: `${days[n]}T16:00:00`, break_minutes: 30, hours: 8.5, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled', locked: i === 0 && n === 0 })))
  const data = { week: W, today: days[4], timezone: 'Australia/Melbourne', owner: true, pay: false, people, away: [{ staff_id: 'p1', from: days[5], to: days[6], word: 'On leave', asked: false }], open: [{ id: 'o1', start: `${days[1]}T10:00:00`, end: `${days[1]}T16:00:00`, role: null, asked: 2 }], needs: [{ date: days[4], hours: null, why: null, closed: 'Christmas Day. Aria does not know if you are opening.' }], check: { near: [], unavailable: [{ staff_member_id: 'p2', day_of_week: 0, available: false, specific_date: null, unavailable_from: null, unavailable_until: null }], leave: [], rest_hours: null, max_week_hours: null, shortest_hours: null } }
  const props = (x: Record<string, unknown> = {}) => ({ data, days, rows: scheduleRows({ people, week: W, shifts, shown: days, view: VIEW, pick: EVERYONE, areas: [{ id: 'a1', name: 'Deli' }] }).rows, view: VIEW, cols: VIEW.cols, onSort: () => {}, shifts, breaches: [{ kind: 'rest', level: 'breach', staff_member_id: 'p3', shift_id: 's3-1', date: days[1], text: 'Less than 10 hours off.' }], editing: null, roomy: false, look: 'board', areas: [{ id: 'a1', name: 'Deli' }], onShift: () => {}, onEmpty: () => {}, onPerson: () => {}, onDay: () => {}, onOpen: () => {}, onAddOpen: () => {}, usual: [{ start: '07:00', end: '16:00', break_minutes: 30, times: 9 }], brush: null, picked: new Set(['p4', 'p5']), focus: null, onTick: () => {}, onTickAll: () => {}, onCover: () => {}, onPeek: () => {}, onMove: () => {}, onPlace: () => {}, onBrush: () => {}, onUsual: () => {}, onMenu: () => {}, ...x })
  it('every person is a 26px row with name, hours, agreed, difference and area; open shifts are the first row; nothing is undefined', async () => {
    const html = await draw('src/components/staff/WeekGrid.tsx', props())
    expect(html.match(/data-testid="roster-person-row"/g)).toHaveLength(35)
    expect(html.match(/class="wg-row" style="display:flex;height:26px/g), 'compact rows are 26px').toHaveLength(35)
    expect(html.indexOf('data-testid="roster-open-row"')).toBeLessThan(html.indexOf('data-testid="roster-person-row"'))
    expect(html).toContain('Person7 Longsurname7'); expect(html).toContain('data-col="hours" data-value="34"'); expect(html).toContain('hours agreed'); expect(html).toContain('data-col="diff" data-value="-4"'); expect(html).toContain('4 hours under')
    for (const c of ['name', 'hours', 'agreed', 'diff', 'area']) expect(html, `a heading that sorts by ${c}`).toContain(`data-testid="roster-sort" data-col="${c}"`)
    expect(html).toContain('aria-label="Sort by difference"'); expect(html.match(/data-testid="shift-chip"/g)).toHaveLength(141)
    expect(html).not.toMatch(/undefined|NaN|\[object/)
  })
  it('the day row and the name column are pinned', async () => {
    const html = await draw('src/components/staff/WeekGrid.tsx', props())
    expect(html).toMatch(/data-day-row="true" style="display:flex;position:sticky;top:0/); expect(html.match(/position:sticky;left:0/g)!.length).toBeGreaterThanOrEqual(37)
  })
  it('a cell says what the day is in words, not colour alone: leave, can’t work, today, a holiday, a lock, a problem, an open shift', async () => {
    const html = await draw('src/components/staff/WeekGrid.tsx', props())
    expect(html).toContain('data-leave="approved"'); expect(html).toContain('>Leave<'); expect(html).toContain('data-availability="cannot"'); expect(html).toContain('>Can’t work<'); expect(html).toContain('data-availability="can"')
    expect(html).toContain('Christmas Day, today'); expect(html).toContain('data-holiday="Christmas Day"'); expect(html).toContain('data-locked="true"'); expect(html).toContain('data-alerts="1"'); expect(html).toMatch(/data-testid="shift-alert" data-shift-id="s3-1" data-rule="rest"[^>]*>Less than 10 hours off\.</); expect(html).toContain('>Open<'); expect(html).toContain('2 asked')
    expect(html, 'at this width every chip says its times the short way, so they line up').toContain('>7-4<'); expect(html).not.toContain('>7 am to 4 pm<'); expect(html, 'a lock is a word too').toContain(' Locked<')
    expect(html, 'each shift offers who can come').toMatch(/data-testid="shift-cover-button"/); expect(html.match(/data-testid="roster-select" data-staff-id="p\d+" aria-pressed="true"/g)).toHaveLength(2); expect(html).toContain('Usual shift, 7 am to 4 pm')
  })
  it('roomy rows are 44px, the owner’s choice', async () => { expect((await draw('src/components/staff/WeekGrid.tsx', props({ roomy: true }))).match(/class="wg-row" style="display:flex;height:44px/g)).toHaveLength(35) })
})

describe('nothing the old header and the column under the schedule could do was lost', () => {
  const src = (f: string) => readFileSync(f, 'utf8'), page = src('src/app/dashboard/staff/roster/page.tsx'), bar = src('src/components/staff/RosterBar.tsx'), sch = src('src/components/staff/Schedule.tsx'), strip = src('src/components/staff/RosterStrip.tsx')
  it.each<[string, () => boolean]>([
    ['week before, week after, any date, this week', () => ['roster-week-prev', 'roster-week-next', 'roster-date-apply', "['this-week', 'This'", 'data-preset="custom"'].every(x => bar.includes(x))],
    ['site picker, asking before unsaved changes are left', () => bar.includes('aria-label="Site"') && page.includes("onSite: id => { if (isDirty && !confirm(")],
    ['copy last week; load, delete and save a template', () => ['onLastWeek', 'p.copy.onLoad(t.id)', 'p.copy.onDelete(t.id)', 'Save week as template'].every(x => bar.includes(x)) && ['handleCopyLastWeek()', 'loadTemplate(t)', 'deleteTemplate(t)', 'saveTemplate()'].every(x => page.includes(x))],
    ['draft with Aria', () => bar.includes('aria-label="Draft with Aria"') && page.includes('<RosterDraftPanel')],
    ['save draft and publish, from one button and its menu', () => bar.includes('roster-status-button') && bar.includes("label: 'Save draft'") && page.includes('onSave: () => void handleSave()') && page.includes('onPublish: () => setAsking(true)') && page.includes('data-testid="publish-confirm" onClick={() => void handlePublish()}')],
    ['the status sentence is still said', () => bar.includes('role="status"') && bar.includes('{st.said}')],
    ['rules, break times, drop changes, take back, who changed it, clear, print', () => ["label: 'Roster rules'", "label: 'Plan break times'", "label: 'Drop my changes'", "label: 'Take it back from staff'", "label: 'Who changed it'", "label: 'Clear the week'", 'for the wall`, href: printHref'].every(x => page.includes(x))],
    ['day, week, 4 weeks, what to show, open shift, undo, redo', () => ["['day', 'Day'", "['weeks', '4 weeks'", 'roster-columns', 'roster-undo', 'roster-redo'].every(x => bar.includes(x)) && sch.includes("label: '+ Open shift'") && sch.includes('OwnerSheet title="What to show"')],
    ['show everyone again after a filter', () => bar.includes('Show everyone') && sch.includes('setPick(EVERYONE)')],
    ['every card under the schedule is in the drawer, and stays mounted while it is shut', () => ['<RosterRuleCheck', '<WageSummary', '<RosterPriceCard', '<WeekOutlook', '<RosterTyped', '<AriaBuilt', 'Staff availability'].every(x => page.includes(x)) && strip.includes("display: tab === t.id ? 'block' : 'none'")],
    ['the load warning, Aria’s reasoning and the toast are still on the page', () => ['{loadNote && (', '{aiReasoning && (', '{toast && ('].every(x => page.includes(x))],
  ])('%s', (_n, ok) => { expect(ok()).toBe(true) })
})

describe('moving, copying and pasting', () => {
  const s0 = { id: 's', staff_member_id: 'ana', staff_name: 'Ana', staff_color: '#111', outlet_id: null, area_id: 'x', area_name: 'X', role: 'Crew', start_time: '2026-12-21T21:00:00', end_time: '2026-12-22T05:00:00', break_minutes: 30, hours: 7.5, cost_cents: 900, notes: null, ai_generated: false, confirmed_by_staff: true, status: 'published', told: '2026-12-21T21:00:00|2026-12-22T05:00:00', locked: false } as never
  const o = (x = {}) => { let n = 0; return { copy: false, area: null, areas: [{ id: 'y', name: 'Y' }], newId: () => `n${++n}`, ...x } }, ana = { id: 'ana', name: 'Ana' }, ben = { id: 'ben', name: 'Ben' }
  it('a night shift moved a day keeps its length and what they were told, and has to be confirmed again', () => { expect(moved(s0, ana, '2026-12-23', o())).toMatchObject({ id: 's', start_time: '2026-12-23T21:00:00', end_time: '2026-12-24T05:00:00', told: '2026-12-21T21:00:00|2026-12-22T05:00:00', confirmed_by_staff: false, area_id: 'x' }) })
  it('given to someone else by dragging, it is theirs, unconfirmed, and nobody has been told', () => { expect(moved(s0, ben, '2026-12-23', o())).toMatchObject({ id: 's', staff_member_id: 'ben', staff_name: 'Ben', told: null, confirmed_by_staff: false }) })
  it('a copy is a new shift and starts clean', () => { expect(moved(s0, ben, '2026-12-23', o({ copy: true }))).toMatchObject({ id: 'n1', staff_member_id: 'ben', told: null }) })
  it('dropped in another area’s band it takes that area; in none, it has none', () => { expect(moved(s0, ana, '2026-12-23', o({ area: 'y' }))).toMatchObject({ area_id: 'y', area_name: 'Y' }); expect(moved(s0, ana, '2026-12-23', o({ area: '' }))).toMatchObject({ area_id: null, area_name: null }) })
  it('one drag over four days is four copies, never on top of the one copied', () => { const r = stamped({ s: s0, cut: false }, ana, ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'], o()); expect(r.map(x => x.start_time.slice(0, 10))).toEqual(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']); expect(new Set(r.map(x => x.id)).size).toBe(4) })
  it('a cut shift goes to one place, as itself', () => { const r = stamped({ s: s0, cut: true }, ben, ['2026-12-22', '2026-12-23'], o()); expect(r.map(x => [x.id, x.start_time.slice(0, 10)])).toEqual([['s', '2026-12-22']]) })
  it('an area’s people count only the part of a shift worked there, and a break between two parts of it', () => {
    const p = { ...(s0 as object), start_time: '2026-12-21T09:00:00', end_time: '2026-12-21T17:00:00', parts: [{ kind: 'work', min: 120, area_id: 'x', area_name: 'X' }, { kind: 'break', min: 30 }, { kind: 'work', min: 90, area_id: 'x', area_name: 'X' }, { kind: 'work', min: 240, area_id: 'y', area_name: 'Y' }], break_minutes: 30 } as never
    expect(inOneArea([p], 'x').map(q => [q.start_time.slice(11, 16), q.end_time.slice(11, 16)])).toEqual([['09:00', '11:00'], ['11:00', '11:30'], ['11:30', '13:00']]); expect(inOneArea([p], 'y').map(q => q.start_time.slice(11, 16))).toEqual(['13:00'])
  })
})
describe('the right-click menus have every item, and the alerts are the check publishing uses', () => {
  const src = (f: string) => readFileSync(f, 'utf8'), sch = src('src/components/staff/Schedule.tsx'), page = src('src/app/dashboard/staff/roster/page.tsx'), rule = src('src/components/staff/RosterRuleCheck.tsx')
  it.each(['edit', 'copy', 'cut', 'paste', 'give', 'find-cover', 'break', 'leave', 'unassign', 'lock', 'comment', 'take-off', 'add', 'usual', 'cant-work', 'restore', 'repeating', 'availability', 'leave-balance', 'week-outline', 'call'])('%s', id => { expect(sch).toContain(`id: '${id}'`) })
  it('one check: the chips, the drawer and the publish sheet all read what /roster/check answered, and the route publishing asks is the same rules', () => {
    expect(rule).toContain("'/api/staff/roster/check'"); expect(page).toContain('onChecked={onChecked}'); expect(page).toContain('breaches={breaches}'); expect(page).toContain('breaches.slice(0, 6)'); expect(page.match(/setBreaches\(/g)).toHaveLength(1)
    expect(src('src/app/api/staff/roster/check/route.ts')).toContain('checkWeek('); expect(src('src/lib/staff/roster-publish.ts')).toContain('checkWeek(')
  })
  it('the check runs well inside a second of the edit', () => { expect(Number(/\}, (\d+)\)   \/\/ TEAM-7/.exec(rule)?.[1])).toBeLessThanOrEqual(150) })
})

describe('a week edited while its save was on the way', () => {
  const s = (id: string, start: string, staff = 'a') => ({ id, staff_member_id: staff, start_time: start }) as unknown as ShiftEntry
  const a = s('1', 'T06'), b = s('2', 'T07'), c = s('3', 'T08')
  it('keeps the shift moved since, takes the rest as saved, and does not bring back one taken off since', () => {
    const moved2 = s('2', 'T07', 'z'), fresh = s('9', 'T10'), saved = [s('1', 'T06'), s('2', 'T07'), s('3', 'T08'), s('8', 'T11')]
    const out = carryOver([a, b, c], [a, moved2, fresh], saved)
    expect(out.map(x => x.id)).toEqual(['1', '2', '9', '8'])   // 3 was taken off since; 8 was added by someone else
    expect(out[0]).toBe(saved[0]); expect(out[1]).toBe(moved2)
  })
  it('drops an untouched shift that the save says has gone', () => { expect(carryOver([a, b], [a, b, c], [a]).map(x => x.id)).toEqual(['1', '3']) })
})

it('counting one area leaves out plain shifts in another area, and shifts with no area', () => {
  const s = (id: string, area_id: string | null) => ({ id, area_id, staff_member_id: 'a', start_time: '2026-12-28T06:00:00', end_time: '2026-12-28T12:00:00' }) as unknown as ShiftEntry
  expect(inOneArea([s('1', 'x'), s('2', 'y'), s('3', null)], 'x')).toHaveLength(1)
})

describe('reading our own save back does not take Undo away', () => {
  const s = (id: string, o = {}) => ({ id, staff_member_id: 'a', start_time: '2026-12-28T06:00:00', end_time: '2026-12-28T12:00:00', break_minutes: 0, ...o }) as unknown as ShiftEntry
  it('cost, colour, order and an empty note are not edits', () => { expect(sameWeek([s('1'), s('2', { notes: null })], [s('2', { cost_cents: 900, staff_color: '#fff', notes: '' }), s('1', { parts: [] })])).toBe(true) })
  it.each([['time', { start_time: '2026-12-28T07:00:00' }], ['person', { staff_member_id: 'b' }], ['break', { break_minutes: 30 }], ['lock', { locked: true }], ['area', { area_id: 'x' }]])('another %s is somebody else’s change', (_n, o) => { expect(sameWeek([s('1')], [s('1', o)])).toBe(false) })
  it('a shift more or fewer is a change', () => { expect(sameWeek([s('1')], [])).toBe(false) })
})

it('undoing after a save keeps the shift another manager added meanwhile', () => {
  const s = (id: string) => ({ id }) as unknown as ShiftEntry, mine = s('1'), late = s('2'), theirs = s('9'), before = [mine], sent = [mine, late], saved = [s('1'), s('2'), theirs]
  expect(othersChanged(sent, saved)).toBe(true); expect(othersChanged(sent, [s('2'), s('1')])).toBe(false)
  expect(carryOver(sent, before, saved).map(x => x.id)).toEqual(['1', '9'])
})

describe('the open shift is scrolled into sight, never under the headings', () => {
  const box = { w: 700, h: 500, head: 28, side: 132 }, chip = (top: number, left = 200) => ({ top, bottom: top + 21, left, right: left + 95 })
  it('stays put when it can be seen', () => { expect(intoSight(chip(56), box)).toEqual({ x: 0, y: 0 }) })
  it('a grid that has no height yet does not push it under the day row', () => { const { y } = intoSight(chip(56), { ...box, h: 0 }); expect(56 - y).toBeGreaterThanOrEqual(28) })
  it('comes out from under the day row and the names', () => { expect(intoSight(chip(10, 100), box)).toEqual({ x: -36, y: -22 }) })
  it('comes up from below, to the middle, and in from the right', () => { expect(intoSight(chip(900, 760), box)).toEqual({ x: 175, y: 650 }) })
})

describe('what the roster waits for before the grid draws', () => {
  const page = readFileSync('src/app/dashboard/staff/roster/page.tsx', 'utf8')
  it('no chart library in the script the page opens with: it was about 400 kB, for a panel that is closed', () => {
    const seen = new Set<string>(), packs = new Set<string>(), go = (f: string) => {
      if (seen.has(f)) return; seen.add(f)
      for (const m of readFileSync(f, 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)(?:[^;'"]*?from\s+)?['"]([^'"]+)['"]/gm)) {
        const base = m[1].startsWith('@/') ? 'src/' + m[1].slice(2) : m[1].startsWith('.') ? path.join(path.dirname(f), m[1]) : null
        if (!base) { packs.add(m[1]); continue }
        const hit = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map(e => base + e).find(x => /\.tsx?$/.test(x) && existsSync(x)); if (hit) go(hit)
      }
    }
    go('src/app/dashboard/staff/roster/page.tsx'); expect(seen.size).toBeGreaterThan(40); expect(packs.has('react')).toBe(true); expect([...packs].filter(x => /recharts|^d3|victory|chart/.test(x))).toEqual([])
  })
  it('the first answer is asked for without the needs, and the team list is not waited for', () => {
    expect(page).toContain("url + '&part=grid'"); expect(page.indexOf('/api/staff/members?')).toBeGreaterThan(page.indexOf('setLoading(false)\n    // TEAM-7'))
  })
  it('while the needs are on their way the strip does not say nobody is short', () => { expect(stripCounts({ week: '2026-12-21', shifts: [], open: [], away: [], breaches: [], shortStretches: null, published: false, waiting: false, dirty: false }).short).toBeNull() })
})

describe('the phone', () => {
  // Priyanka's bar in the pictures: 137px of a 322px track, and words of 142px that ran off its end in white.
  const size = (t: string) => Math.ceil(t.length * 5.9), bar = (left: number, width: number, time: string, more = ' · Notice') => barWords({ left, width, track: 322, time, more, short: '10:30a-2:06p', size })
  it('words that nearly fit a bar go beside it, never off its end', () => {
    expect(bar(17, 137, '6 am to 2:06 pm')).toEqual({ text: '6 am to 2:06 pm · Notice', at: 'after' })
    expect(bar(17, 160, '6 am to 2:06 pm')).toEqual({ text: '6 am to 2:06 pm · Notice', at: 'on' })
    expect(bar(180, 66, '3 to 7 pm').at).toBe('before')
  })
  it('with no room beside it either, the last part is left off first', () => { expect(bar(100, 137, '6 am to 2:06 pm')).toEqual({ text: '6 am to 2:06 pm', at: 'on' }) })
  it('wherever a bar is, words it is given fit where they are put', () => {
    for (let left = 0; left < 310; left += 7) for (let width = 12; left + width <= 322; width += 7) { const w = bar(left, width, '10:30 am to 2:06 pm'), room = w.at === 'on' ? width - 11 : w.at === 'after' ? 322 - left - width - 5 : left - 5; expect(size(w.text), `${left} ${width}`).toBeLessThanOrEqual(room) }
  })
  it('somebody in two areas has two rows and is counted once, on the phone’s week as on the laptop’s', () => {
    expect(peopleWords([{ p: { id: 'a' } }, { p: { id: 'b' } }, { p: { id: 'a' } }])).toBe('2 people'); expect(peopleWords([{ p: { id: 'a' } }, { p: { id: 'a' } }])).toBe('1 person')
    for (const f of ['WeeksView', 'WeekGrid']) { const t = readFileSync(`src/components/staff/${f}.tsx`, 'utf8'); expect(t).toContain('peopleWords(rows)'); expect(t).not.toMatch(/rows\.length\} people/) }
  })
})

describe('the open row, one line high', () => {
  const o = (a: number, asked = 0) => ({ start_time: `2026-12-21T${String(a).padStart(2, '0')}:30:00`, end_time: `2026-12-22T0${a % 5}:06:00`, asked })
  it('whatever the day and the room, the times shown and the "+N" fit', () => {
    for (let many = 0; many < 24; many++) for (let room = 95; room < 260; room += 5) { const day = Array.from({ length: many }, (_, i) => o(i, i % 4 ? 0 : 1)), n = openFit(day, room), used = day.slice(0, n).reduce((t, x) => t + openWidth(x) + 2, 0) - 2 + (n < many ? 2 + openMore(many - n) : 0); if (n || many) expect(n === 0 ? 0 : used, `${many} in ${room}`).toBeLessThanOrEqual(room) }
  })
  it('three short ones that fit are all shown', () => { const s = (a: string, z: string) => ({ start_time: `2026-12-21T${a}:00:00`, end_time: `2026-12-21T${z}:00:00`, asked: 0 }); expect(openFit([s('07', '16'), s('08', '17'), s('09', '18')], 99)).toBe(3); expect(openFit([s('07', '16'), s('08', '17'), s('09', '18'), s('09', '18')], 99)).toBe(2) })
})
