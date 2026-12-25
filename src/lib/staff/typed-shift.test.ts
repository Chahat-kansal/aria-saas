// TEAM-7 — a shift typed into a cell. Strict: what could be two things is asked about, never guessed.
import { describe, expect, it } from 'vitest'
import { readTyped } from './typed-shift'
import { fitFor } from './fit-words'
const shop = { from: 420, to: 1260 }, t = (x: string, o = {}) => readTyped(x, { shop, ...o })
describe('typed shifts', () => {
  it.each([['8-4', 480, 960], ['8a-4p', 480, 960], ['7:30-3', 450, 900], ['0800-1600', 480, 960], ['12-4p', 720, 960], ['6-2', 360, 840], ['4p-10p', 960, 1320], ['9 to 5', 540, 1020]])('%s', (x, from, to) => { expect(t(x)).toMatchObject({ ok: true, from, to }) })
  it('a night shift runs into the next day', () => { expect(t('9p-5a')).toMatchObject({ ok: true, from: 1260, to: 1740 }) })
  it('a break can be typed after it', () => { expect(t('8-4 30m')).toMatchObject({ ok: true, brk: 30 }); expect(t('8-4 no break')).toMatchObject({ ok: true, brk: 0 }); expect(t('8-4')).toMatchObject({ brk: null }) })
  it('a saved shift’s name', () => { expect(t('Open', { saved: [{ name: 'open', start: '06:00', end: '14:00', break_minutes: 30 }] })).toEqual({ ok: true, from: 360, to: 840, brk: 30 }) })
  it('says what it did not understand', () => { for (const [x, said] of [['', 'like 8-4'], ['banana', 'not one of your saved shifts'], ['8', 'needs a start and a finish'], ['8-xx', '"xx" is not a time']]) { const r = t(x); expect(r.ok).toBe(false); expect((r as { why: string }).why).toContain(said) } })
  it('asks when it could be two shifts', () => { const r = readTyped('8-12', { shop: { from: 0, to: 1440 } }); expect(r.ok).toBe(false); expect((r as { why: string }).why).toMatch(/Is that .* or .*\? Add a or p/) })
})
describe('one word for each row while a shift is dragged', () => {
  const c = { shifts: [{ id: '1', staff_member_id: 'busy', start_time: '2026-12-21T09:00:00', end_time: '2026-12-21T13:00:00' }], leave: [{ staff_id: 'away', start_date: '2026-12-21', end_date: '2026-12-21', status: 'approved' }], unavailable: [], untrained: new Map([['new', ['x']]]) }
  it.each([['free', true, 'Free'], ['busy', false, 'Clash'], ['away', false, 'On leave'], ['new', false, 'Not trained']])('%s', (id, ok, word) => { expect(fitFor(id, '2026-12-21T10:00:00', '2026-12-21T14:00:00', c)).toMatchObject({ ok, word }) })
})

it('refuses a minute past 59 instead of rolling it into the next hour', () => { expect(readTyped('7:75-3').ok).toBe(false); expect(readTyped('8-3:60').ok).toBe(false) })
