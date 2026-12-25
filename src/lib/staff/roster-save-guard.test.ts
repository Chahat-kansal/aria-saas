import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

/**
 * TEAM-7 S0 — a week is ONE pos_rosters row holding every shift. A page that saved its own copy of the week took off every
 * shift somebody else had added since it was opened, and on a published week wrote those down as "removed" for staff to see.
 * These run saveWeek / editWeek / publishWeek against the schema database (the live columns of pos_rosters, agent_settings
 * and audit_logs), with two "pages" that each hold the week as they loaded it.
 *
 * MUTATION CHECKS (each turned this file red, counts in reports/team7/s0/save.md):
 *  M1 mergeWeek ignores the base (returns the saver's list)            M2 drop the "both changed" clash
 *  M3 drop the updated_at guard on the save                            M4 let a page with no version take shifts off
 *  M5 let a publish go ahead over changes the publisher has not seen   M6 keep the waiting copy as the saver sent it
 *  M7 count a staff answer as a change to the shift
 */
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, sms: [] as string[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (_to: string, m: string) => { h.sms.push(m); return { ok: true } } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/staff/notices-store', () => ({ syncNotices: async () => undefined }))

import { editWeek, lockedAsStored, lockedTotals, mergeWeek, readWeek, readWorkingWeek, saveWeek, type SaveWeekInput } from './roster-store'
import { publishWeek } from './roster-publish'
import { applyAnswer } from './shift-answers'
import { loadPending } from './roster-pending'
import { removedShifts, usableShifts } from './roster-shape'
import type { ShiftEntry } from './roster'

const TZ = 'Australia/Melbourne', WEEK = '2027-01-04', B = 'b1'
const shift = (id: string, who: string, day: string, from = '09:00', to = '17:00', more: Partial<ShiftEntry> = {}): ShiftEntry => ({
  id, staff_member_id: who, staff_name: who[0].toUpperCase() + who.slice(1), staff_color: '#000', outlet_id: 'main', area_id: null, area_name: null, role: 'Barista',
  start_time: `${day}T${from}:00`, end_time: `${day}T${to}:00`, break_minutes: 30, hours: 7.5, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled', ...more,
})
const MON = '2027-01-04', TUE = '2027-01-05', WED = '2027-01-06', THU = '2027-01-07'
const db = () => h.db as unknown as Parameters<typeof saveWeek>[0]
const row = () => h.db.tables.pos_rosters[0]
const stored = () => usableShifts(row().shifts, TZ).shifts
const ids = (s: ShiftEntry[]) => s.map(x => x.id).sort()
/** What a roster page holds after it loads the week: the list on screen, which is also what it later sends as `base`. */
const open = async () => (await readWorkingWeek(db(), B, WEEK, TZ, null)).shifts
/** The page's Save draft, as the route calls the store: the browser's list and the list it loaded. `base: undefined` = an old page. */
const save = (shifts: ShiftEntry[], base: ShiftEntry[] | undefined, by: string, more: Partial<SaveWeekInput> = {}) => saveWeek(db(), {
  businessId: B, weekStart: WEEK, timezone: TZ, shifts, totalHours: 0, totalCostCents: 0, status: 'draft', outletId: null, replace: true,
  guarded: true, base, by: { user_id: by, name: by }, ...more,
} as SaveWeekInput)
const publish = (shifts: ShiftEntry[], base: ShiftEntry[] | undefined, by = 'Ana') => publishWeek({ db: db() as never, bid: B, weekStart: WEEK, shifts, site: null, notifyAll: false, by: { user_id: by, name: by }, guarded: true, base } as Parameters<typeof publishWeek>[0])

beforeEach(async () => {
  h.sms = []
  h.db = schemaDb({
    businesses: [{ id: B, name: 'Test Café' }],
    pos_outlets: [{ id: 'main', business_id: B, name: 'Main' }],
    staff_members: ['sam', 'tia', 'uma', 'vik'].map(id => ({ id, business_id: B, first_name: id, last_name: 'T', mobile: '+61400000000', status: 'active' })),
  })
  const first = await saveWeek(db(), { businessId: B, weekStart: WEEK, timezone: TZ, shifts: [shift('s1', 'sam', MON), shift('s2', 'tia', TUE)], totalHours: 15, totalCostCents: 0, status: 'draft', outletId: null, replace: true })
  expect(first.ok).toBe(true)
})

describe('the claim: a page saving its own copy of the week takes off what someone else added', () => {
  it('two managers: B saves from a page opened before A added shifts, and A\'s shifts are still there', async () => {
    const pageA = await open(), pageB = await open()
    expect((await save([...pageA, shift('a1', 'uma', WED), shift('a2', 'vik', THU)], pageA, 'Ana')).ok).toBe(true)
    // B never saw a1 and a2. B moves Sam's Monday and saves.
    const r = await save(pageB.map(s => (s.id === 's1' ? { ...s, start_time: `${MON}T10:00:00` } : s)), pageB, 'Ben')
    expect(r.ok).toBe(true)
    expect(ids(stored())).toEqual(['a1', 'a2', 's1', 's2'])
    expect(stored().find(s => s.id === 's1')!.start_time).toBe(`${MON}T10:00:00`)
  })
})

const move = (list: ShiftEntry[], id: string, from: string) => list.map(s => (s.id === id ? { ...s, start_time: `${s.start_time.slice(0, 10)}T${from}:00` } : s))
const confirm = async (id: string, who: string) => { const r = await editWeek(db(), B, WEEK, TZ, id, shifts => applyAnswer(shifts, id, who, { kind: 'confirm' }, new Date().toISOString())); expect(r.ok).toBe(true) }
const gone = () => removedShifts(row().shifts).map(g => g.removed_shift.id)

describe('two managers', () => {
  it('what the saver took off is taken off, and what the other one added stays', async () => {
    const pageA = await open(), pageB = await open()
    await save([...pageA, shift('a1', 'uma', WED)], pageA, 'Ana')
    const r = await save(pageB.filter(s => s.id !== 's2'), pageB, 'Ben')
    expect(r.ok && r.merged?.others).toBe(1)
    expect(ids(stored())).toEqual(['a1', 's1'])
  })

  it('both changed the same shift: the first change stays, the second is refused for that shift, by name and day, and the rest of the save lands', async () => {
    const pageA = await open(), pageB = await open()
    await save(move(pageA, 's1', '07:00'), pageA, 'Ana')
    const r = await save([...move(pageB, 's1', '11:00'), shift('b1', 'vik', THU)], pageB, 'Ben')
    if (!r.ok) throw new Error('refused')
    expect(r.merged?.clashes.map(c => [c.shift_id, c.staff_name, c.day])).toEqual([['s1', 'Sam', 'Mon, 4 Jan']])
    expect(r.merged?.clashes[0].text).toBe("Sam's Mon, 4 Jan shift was changed by someone else while you had this page open, so your change to it was not saved. It is shown as they left it.")
    expect(stored().find(s => s.id === 's1')!.start_time).toBe(`${MON}T07:00:00`)   // Ana's, not lost
    expect(ids(stored())).toEqual(['b1', 's1', 's2'])                                // Ben's other change landed
  })

  it('one took a shift off that the other had changed: it is not taken off, and the saver is told', async () => {
    const pageA = await open(), pageB = await open()
    await save(move(pageA, 's2', '12:00'), pageA, 'Ana')
    const r = await save(pageB.filter(s => s.id !== 's2'), pageB, 'Ben')
    expect(r.ok && r.merged?.clashes[0].text).toBe("Tia's Tue, 5 Jan shift was changed by someone else while you had this page open, so it was not taken off.")
    expect(ids(stored())).toEqual(['s1', 's2'])
  })

  it('the same change made twice is not a clash, and a save with nothing new from anyone is saved exactly as sent', async () => {
    const pageA = await open(), pageB = await open()
    await save(move(pageA, 's1', '07:00'), pageA, 'Ana')
    const r = await save(move(pageB, 's1', '07:00'), pageB, 'Ben')
    expect(r.ok && r.merged?.clashes).toEqual([])
    const fresh = await open(), again = await save(move(fresh, 's2', '08:00'), fresh, 'Ben')
    expect(again.ok && again.merged).toBeUndefined()
  })
})

describe('phone and laptop', () => {
  it('the same manager saves on the phone, then from the laptop page that was already open: both sets of changes are on the week', async () => {
    const laptop = await open(), phone = await open()
    await save([...phone, shift('p1', 'uma', WED)], phone, 'Ana')
    await save(move(phone, 's2', '06:00').concat(shift('p1', 'uma', WED)), [...phone, shift('p1', 'uma', WED)], 'Ana')   // a second phone save, from what the first one left
    const r = await save([...laptop.filter(s => s.id !== 's1'), shift('l1', 'vik', THU)], laptop, 'Ana')
    expect(r.ok).toBe(true)
    expect(ids(stored())).toEqual(['l1', 'p1', 's2'])
    expect(stored().find(s => s.id === 's2')!.start_time).toBe(`${TUE}T06:00:00`)
  })
})

describe('a staff member confirms a shift while the manager moves another', () => {
  it('the confirmation made after the page was opened is kept, and is not treated as someone else changing the shift', async () => {
    const page = await open()
    await confirm('s2', 'tia')
    const r = await save(move(page, 's1', '10:00'), page, 'Ana')
    expect(r.ok && (r.merged?.clashes ?? [])).toEqual([])
    expect(stored().find(s => s.id === 's2')).toMatchObject({ confirmed_by_staff: true })
    expect(stored().find(s => s.id === 's1')!.start_time).toBe(`${MON}T10:00:00`)
  })

  it('the manager moves the very shift the person just confirmed: the move lands, with no clash (they are asked again, as before)', async () => {
    const page = await open()
    await confirm('s2', 'tia')
    const r = await save(move(page, 's2', '10:00'), page, 'Ana')
    expect(r.ok && (r.merged?.clashes ?? [])).toEqual([])
    expect(stored().find(s => s.id === 's2')).toMatchObject({ start_time: `${TUE}T10:00:00`, confirmed_by_staff: false })
  })

  it('the confirmation lands between the save reading the week and writing it: the save reads again instead of writing over it', async () => {
    const page = await open()
    let landed = false
    const r = await save(move(page, 's1', '10:00'), page, 'Ana', {
      // `stamp` runs after the read and before the write: the staff member's answer is written at exactly that moment.
      stamp: s => {
        if (!landed) { landed = true; const live = row(); live.shifts = (live.shifts as ShiftEntry[]).map(x => (x.id === 's2' ? { ...x, confirmed_by_staff: true, answered_at: '2027-01-01T00:00:00.000Z' } : x)); live.updated_at = '2027-01-01T00:00:00.000Z' }
        return s
      },
    })
    expect(r.ok).toBe(true)
    expect(landed).toBe(true)
    expect(stored().find(s => s.id === 's2')).toMatchObject({ confirmed_by_staff: true })
    expect(stored().find(s => s.id === 's1')!.start_time).toBe(`${MON}T10:00:00`)
  })
})

describe('a published week', () => {
  beforeEach(async () => { const page = await open(); expect((await publish(page, page)).status).toBe(200); h.sms = [] })

  it('a publish from a page that is behind is refused: nothing written, nobody texted, nothing recorded as removed', async () => {
    const pageA = await open(), pageB = await open()
    expect((await publish([...pageA, shift('a1', 'uma', WED)], pageA)).status).toBe(200)
    expect(h.sms).toHaveLength(1)   // Uma, about her new shift
    const before = JSON.stringify(row())
    const r = await publish(move(pageB, 's1', '10:00'), pageB, 'Ben')
    expect(r.status).toBe(409)
    expect(r.body).toMatchObject({ code: 'roster_changed', error: "This week was changed after you opened this page (Uma's Wed, 6 Jan shift). Nothing was published and nobody was told. Reload the page to see the week as it is now, then publish." })
    expect(JSON.stringify(row())).toBe(before)
    expect(h.sms).toHaveLength(1)
    expect(gone()).toEqual([])
    // Ben loads again and publishes his move: Uma's shift is still hers, and nobody is told a shift was taken off.
    const reloaded = await open(), ok = await publish(move(reloaded, 's1', '10:00'), reloaded, 'Ben')
    expect(ok.status).toBe(200)
    expect(ok.body.removed).toEqual([])
    expect(ids(stored())).toEqual(['a1', 's1', 's2'])
    expect(gone()).toEqual([])
  })

  it('a draft saved from a page that is behind keeps the other manager\'s shift, and "take the week back" from it records no removal', async () => {
    const pageA = await open(), pageB = await open()
    await publish([...pageA, shift('a1', 'uma', WED)], pageA)
    const r = await save(move(pageB, 's1', '10:00'), pageB, 'Ben')
    expect(r.ok && r.waiting).toBe(true)
    expect(ids(await open())).toEqual(['a1', 's1', 's2'])
    expect(ids(stored())).toEqual(['a1', 's1', 's2'])   // staff still see the week as published
    const back = await save(pageB, pageB, 'Ben', { hide: true })
    expect(back.ok).toBe(true)
    expect(ids(stored())).toEqual(['a1', 's1', 's2'])
    expect(gone()).toEqual([])
  })

  it('two managers each save changes that wait: the second does not throw the first one\'s away', async () => {
    const pageA = await open(), pageB = await open()
    await save([...pageA, shift('a1', 'uma', WED)], pageA, 'Ana')
    const r = await save(move(pageB, 's1', '10:00'), pageB, 'Ben')
    expect(r.ok && r.merged?.others).toBe(1)
    const working = await open()
    expect(ids(working)).toEqual(['a1', 's1', 's2'])
    expect(working.find(s => s.id === 's1')!.start_time).toBe(`${MON}T10:00:00`)
    expect((await loadPending(B, 'main', WEEK))?.by).toBe('Ben')
  })

  it('a shift really taken off by a page that is up to date is still recorded and still reported to the owner', async () => {
    const page = await open(), r = await publish(page.filter(s => s.id !== 's2'), page)
    expect(r.status).toBe(200)
    expect(gone()).toEqual(['s2'])
    expect(r.body.removed).toEqual([{ staff_id: 'tia', name: 'Tia', day: 'Tue, 5 Jan' }])
  })
})

describe('a page from before saves carried a version (a cached phone app)', () => {
  it('adds and changes land', async () => {
    const page = await open()
    const r = await save([...move(page, 's1', '10:00'), shift('o1', 'uma', WED)], undefined, 'Old')
    expect(r.ok).toBe(true)
    expect(ids(stored())).toEqual(['o1', 's1', 's2'])
  })

  it('it never takes off a shift: the save is refused in plain words and nothing changes', async () => {
    const old = await open(), pageA = await open()
    await save([...pageA, shift('a1', 'uma', WED)], pageA, 'Ana')
    const before = JSON.stringify(row())
    const r = await save(move(old, 's1', '10:00'), undefined, 'Old')
    expect(r).toMatchObject({ ok: false, stale: { reason: 'no_version', shifts: [{ shift_id: 'a1', staff_name: 'Uma', day: 'Wed, 6 Jan' }] }, error: "This page is out of date, so it cannot take shifts off the roster safely. Uma's Wed, 6 Jan shift would have been removed. Nothing was changed. Reload the page, then make your change again." })
    expect(JSON.stringify(row())).toBe(before)
  })

  it('on a published week: no publish, no text, no removal recorded', async () => {
    const old = await open()
    expect((await publish(old, old)).status).toBe(200)
    const pageA = await open()
    await publish([...pageA, shift('a1', 'uma', WED)], pageA)
    h.sms = []
    const r = await publish(old, undefined, 'Old')
    expect(r.status).toBe(409)
    expect(h.sms).toEqual([])
    expect(gone()).toEqual([])
    expect(ids(stored())).toEqual(['a1', 's1', 's2'])
  })

  it('a list built on the server (not a page\'s copy) still replaces the week, as before', async () => {
    const r = await saveWeek(db(), { businessId: B, weekStart: WEEK, timezone: TZ, shifts: [shift('x1', 'vik', THU)], totalHours: 0, totalCostCents: 0, status: 'draft', outletId: null, replace: true })
    expect(r.ok).toBe(true)
    expect(ids(stored())).toEqual(['x1'])
  })
})

describe('mergeWeek', () => {
  const base = [shift('s1', 'sam', MON), shift('s2', 'tia', TUE)]
  it('an answer, a price or a notice on a shift is not a change by someone else', () => {
    const now = [{ ...base[0], confirmed_by_staff: true, answered_at: 'x', cost_cents: 999, told: 'y' }, base[1]]
    expect(mergeWeek(base, now, move(base, 's2', '10:00'), TZ)).toMatchObject({ others: 0, clashes: [] })
  })
  it('counts what somebody else added, changed and took off', () => {
    const now = [...move(base, 's1', '07:00').filter(s => s.id !== 's2'), shift('n1', 'uma', WED)]
    const m = mergeWeek(base, now, base, TZ)
    expect(m.others).toBe(3)
    expect(ids(m.shifts)).toEqual(['n1', 's1'])
    expect(m.shifts.find(s => s.id === 's1')!.start_time).toBe(`${MON}T07:00:00`)
  })
  it('the saver changed a shift somebody else took off: it stays off and the saver is told', () => {
    const m = mergeWeek(base, [base[1]], move(base, 's1', '10:00'), TZ)
    expect(ids(m.shifts)).toEqual(['s2'])
    expect(m.clashes[0].text).toBe("Sam's Mon, 4 Jan shift was taken off by someone else while you had this page open, so your change to it was not saved.")
  })
})

describe('readWeek is unchanged by a refused save', () => {
  it('reads the stored week', async () => { expect(ids((await readWeek(db(), B, WEEK, TZ, null)).shifts)).toEqual(['s1', 's2']) })
})

describe('TEAM-7 — a locked shift goes back exactly as stored', () => {
  const raw = { locked: true, id: 'k', end_time: `${WED}T17:00:00`, staff_member_id: 'uma', staff_name: 'Uma', start_time: `${WED}T09:00:00`, break_minutes: 30, cost_cents: 0, odd: 1 }
  const lay = () => { row().shifts = [...(row().shifts as unknown[]), raw]; row().status = 'draft' }
  const kept = () => JSON.stringify((row().shifts as Array<{ id: string }>).find(x => x.id === 'k'))
  it('saving the week with a new price on it, and shifts added round it, does not change a byte', async () => {
    lay(); const page = await open()
    expect((await save([...page.map(s => ({ ...s, cost_cents: 9999, hours: 7.5, pay_flags: ['overtime_unverified'] as never })), shift('n', 'vik', THU)], page, 'Ana', { totalCostCents: 4444 })).ok).toBe(true)
    expect(kept()).toBe(JSON.stringify(raw)); expect(ids(stored())).toContain('n'); expect(row().total_cost_cents).toBe(4444)
  })
  it.each([['unlocked', { locked: false }], ['moved', { start_time: `${WED}T10:00:00` }], ['given away', { staff_member_id: 'vik' }], ['noted', { notes: 'Bring keys' }], ['given a break time', { break_at: '12:00' }]])('%s by the owner, the change is saved', (_n, o) => {
    const s = { ...usableShifts([raw], TZ).shifts[0], ...o }; expect(lockedAsStored([raw], [s], TZ)[0]).toBe(s)
  })
  it('a shift that is not locked is saved as it was sent', () => { const free = { ...raw, locked: false }, s = usableShifts([free], TZ).shifts[0]; expect(lockedAsStored([free], [s], TZ)[0]).toBe(s) })
  it('the week’s wages on screen are the total worked out at the save, not the older cost on the locked shift', () => {
    const shifts = usableShifts([raw], TZ).shifts, week = { shifts, row: { total_cost_cents: 4444 } as never }
    expect(lockedTotals({ total_cost_cents: 0 }, week).total_cost_cents).toBe(4444)
    expect(lockedTotals({ total_cost_cents: 7 }, { ...week, waiting: {} }).total_cost_cents).toBe(7)
    expect(lockedTotals({ total_cost_cents: 7 }, { ...week, shifts: shifts.map(s => ({ ...s, locked: false })) }).total_cost_cents).toBe(7)
  })
})
