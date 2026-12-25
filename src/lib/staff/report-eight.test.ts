import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

/**
 * TEAM-7 bar 30 — the eight reports a manager runs every week: right against stored data, on screen and in each kind of file.
 * MUTATION CHECKS (each turned this file red, see reports/team7/plan/report.md): R1 an absent shift is counted; R2 leave asked for is shown as granted;
 * R3 approved hours are listed as not approved; R4 only rostered people are on the team sheet; R5 the PDF stops after one page; R6 the team sheet
 * runs on to a second page; R7 missing wages go into the Excel file as 0; R8 a casual with no agreed hours is given 0.
 */
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, exports: [] as unknown[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.from(t), auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'o@example.com' } } }) } }) }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: async (x: unknown) => { h.exports.push(x); return { ok: true } } }))

import { POST } from '@/app/api/staff/reports/builder/route'
import { pdfText } from '@/lib/pdf-text'
import { cellWords, EVERY_WEEK, READY } from './report-builder'
import { reportPdf } from './report-pdf'
import { buildReport, type Built } from './report-store'

const FIRST = ['Ana', 'Ben', 'Cas', 'Dee', 'Eli']
const person = (i: number, o: Record<string, unknown> = {}) => ({ id: 's' + i, business_id: 'b1', first_name: FIRST[i] ?? 'P' + i, last_name: 'Last' + i, status: 'active', position: 'Shop assistant', employment_type: 'casual', pay_rate_cents: 3000, custom_fields: {}, mobile: '0400 000 00' + i, ...o })
const shift = (id: string, i: number, day: string, a: string, b: string, hours: number, o: Record<string, unknown> = {}) => ({ id, staff_member_id: 's' + i, staff_name: FIRST[i] + ' Last' + i, start_time: `${day}T${a}:00`, end_time: `${day}T${b}:00`, break_minutes: 0, hours, cost_cents: 0, status: 'scheduled', area_name: 'Dairy', ...o })
const sheet = (id: string, i: number, from: string, to: string, o: Record<string, unknown> = {}) => ({ id, business_id: 'b1', staff_member_id: 's' + i, staff_name: FIRST[i] + ' Last' + i, clock_in: from, clock_out: to, break_minutes: 0, approved: false, pay_rate_cents: 3000, allowances: [], ...o })
const build = async (id: string) => { const b = await buildReport('b1', READY.find(r => r.id === id)!.def); if ('error' in b) throw new Error(b.error); return b }
const table = (b: Built) => b.result.rows.map(r => Object.fromEntries(r.map((c, i) => [b.result.columns[i].id, c.v])))
const file = async (id: string, format: string) => { const r = READY.find(x => x.id === id)!, res = await POST(new Request('http://t', { method: 'POST', body: JSON.stringify({ action: 'file', def: r.def, name: r.name, format }) })); return { type: res.headers.get('content-type'), name: res.headers.get('content-disposition'), bytes: Buffer.from(await res.arrayBuffer()), status: res.status } }
const pages = (b: Buffer) => (b.toString('latin1').match(/\/Type \/Page(?!s)/g) ?? []).length

beforeEach(() => {
  h.exports = []; vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-05-12T02:00:00Z') }) // Wed 12 May, noon in Melbourne (UTC+10)
  h.db = schemaDb({
    businesses: [{ id: 'b1', user_id: 'u1', name: 'Harbour Lane', industry: 'grocery', business_state: 'VIC' }], pos_outlets: [{ id: 'main', business_id: 'b1', name: 'Main', is_active: true, is_default: true }],
    staff_members: [person(0, { employment_type: 'part_time', custom_fields: { hr: { week_hours: 20 } } }), person(1), person(2), person(3, { employment_type: 'full_time' }), person(4)],
    pos_rosters: [{ business_id: 'b1', outlet_id: 'main', week_start: '2027-05-10', status: 'published', published: true, updated_at: 'x', shifts: [
      shift('a', 0, '2027-05-10', '09:00', '15:00', 6), shift('b', 0, '2027-05-12', '09:00', '14:00', 5), shift('c', 1, '2027-05-12', '10:00', '11:30', 1.5), shift('d', 2, '2027-05-12', '06:00', '12:00', 6, { absent: { at: 'x' } }), shift('e', 3, '2027-05-11', '22:00', '23:00', 1)] }],
    staff_shifts: [{ id: 'o', business_id: 'b1', status: 'open', staff_name: '', start_time: '2027-05-12T06:00:00.000Z', end_time: '2027-05-12T10:00:00.000Z', break_minutes: 0, role: 'Baker' }],
    staff_leave: [{ id: 'l1', business_id: 'b1', staff_id: 's4', leave_type: 'annual', status: 'approved', start_date: '2027-05-12', end_date: '2027-05-13' }, { id: 'l2', business_id: 'b1', staff_id: 's2', leave_type: 'sick', status: 'pending', start_date: '2027-05-13', end_date: '2027-05-13' }],
    pos_timesheets: [sheet('t1', 0, '2027-05-02T23:00:00Z', '2027-05-03T05:00:00Z'), sheet('t2', 1, '2027-05-03T23:00:00Z', '2027-05-04T03:00:00Z', { pay_rate_cents: null }), sheet('t3', 0, '2027-05-04T23:00:00Z', '2027-05-05T05:00:00Z', { approved: true, allowances: [{ type: 'edit', at: '2027-05-06T00:00:00Z', by_name: 'Olga', why: 'Forgot to clock out', was: { clock_out: null }, now: { clock_out: '2027-05-05T05:00:00Z' } }] })],
  })
  h.db.tables.staff_members[1].pay_rate_cents = null
})

describe('each report says what is stored', () => {
  it('there are eight, under the names agreed', () => { expect(EVERY_WEEK).toEqual(['weekly-roster', 'daily-team-sheet', 'agreed-vs-rostered', 'rule-breaches', 'short-shifts', 'leave-calendar', 'unapproved-hours', 'timecard-edits']) })
  it('weekly roster: everyone, each day’s times, leave, and hours that leave out an absent shift', async () => {
    const b = await build('weekly-roster'), t = table(b)
    expect(t.map(r => [r.person, r.hours])).toEqual([['Ana Last0', 11], ['Ben Last1', 1.5], ['Cas Last2', 0], ['Dee Last3', 1], ['Eli Last4', 0]])
    expect(t[0]).toMatchObject({ mon: '09:00-15:00', tue: null, wed: '09:00-14:00' }); expect(t[4]).toMatchObject({ wed: 'annual leave', thu: 'annual leave' }); expect(b.result.totals!.at(-1)!.v).toBe(13.5)
    expect(b.notes.join(' ')).toContain('1 open shift still to fill: Wed 16:00-20:00')
  })
  it('daily team sheet: all five by name, working or not', async () => {
    const t = table(await build('daily-team-sheet')); expect(t.map(r => r.person).sort()).toEqual(['Ana Last0', 'Ben Last1', 'Cas Last2', 'Dee Last3', 'Eli Last4'])
    expect(t.find(r => r.person === 'Ana Last0')).toMatchObject({ shift: '09:00-14:00', area: 'Dairy', hours: 5 }); expect(t.find(r => r.person === 'Eli Last4')).toMatchObject({ shift: null, state: 'Annual leave' }); expect(t.find(r => r.person === 'Cas Last2')).toMatchObject({ shift: null, hours: 0 })
  })
  it('agreed against rostered: a casual has no agreed hours, and a full-timer with none on file is named, not given 38', async () => {
    const b = await build('agreed-vs-rostered'), t = table(b); expect(t[0]).toMatchObject({ agreed: 20, rostered: 11, difference: -9, shifts: 2 }); expect(t[1]).toMatchObject({ agreed: null, difference: null }); expect(b.notes.join(' ')).toContain('No agreed hours on file for Dee Last3.')
  })
  it('rule breaches are the roster check’s own, and short shifts are the ones under the award’s shortest', async () => {
    const all = table(await build('rule-breaches')), short = table(await build('short-shifts')), own = await (await import('./roster-check-load')).checkWeek('b1', '2027-05-10', h.db.tables.pos_rosters[0].shifts as unknown[], 'main')
    expect(all.map(r => r.words).sort()).toEqual(own.breaches.map(b => b.text).sort()); expect(all.length).toBeGreaterThan(0)
    expect(short).toMatchObject([{ person: 'Ben Last1', start: '10:00', finish: '11:30', hours: 1.5 }]); expect(String(short[0].words)).toMatch(/shortest shift for a casual/)
  })
  it('leave calendar: granted and asked for are kept apart', async () => { expect(table(await build('leave-calendar'))).toEqual([{ date: '2027-05-12', weekday: 'Wednesday', off: 'Eli Last4 (annual leave)', asked: null, people: 1 }, { date: '2027-05-13', weekday: 'Thursday', off: 'Eli Last4 (annual leave)', asked: 'Cas Last2 (sick leave)', people: 2 }]) })
  it('hours not approved: only those, and a missing pay rate is not $0', async () => {
    const b = await build('unapproved-hours'), t = table(b); expect(t.map(r => [r.person, r.hours])).toEqual([['Ana Last0', 6], ['Ben Last1', 4]]); expect(t[0].wages).toBeGreaterThan(0); expect(t[1].wages).toBeNull()
  })
  it('timecard changes: what, who and why, in the timecard’s own words', async () => { expect(table(await build('timecard-edits'))).toEqual([{ date: '2027-05-05', person: 'Ana Last0', words: 'Olga changed finish none to 15:00 on 06/05/2027. Why: Forgot to clock out' }]) })
})

describe('files', () => {
  it('all eight come as a real PDF and a real workbook, with the same words and figures as the screen, and each is recorded', async () => {
    for (const id of EVERY_WEEK) {
      const b = await build(id), pdf = await file(id, 'pdf'), x = await file(id, 'xlsx'), words = (await pdfText(pdf.bytes)).text.replace(/\s+/g, ' ')
      expect([pdf.status, pdf.type, pdf.bytes.subarray(0, 5).toString()]).toEqual([200, 'application/pdf', '%PDF-']); expect(pdf.name).toContain('.pdf')
      for (const r of b.result.rows) for (const [i, c] of r.entries()) for (const w of cellWords(c, b.result.columns[i]).split(' ')) expect(words, id).toContain(w.replace('’', '’'))
      const wb = new (await import('exceljs')).default.Workbook(); await wb.xlsx.load(x.bytes as never); const ws = wb.worksheets[0]
      expect(ws.getRow(3).getCell(1).value).toBe(b.result.columns[0].label); expect(ws.rowCount).toBeGreaterThanOrEqual(3 + b.result.rows.length)
    }
    expect(h.exports).toHaveLength(16)
  }, 60_000)
  it('a missing wage is an empty Excel cell with a count beside the total, and dollars are dollars', async () => {
    const x = await file('unapproved-hours', 'xlsx'), wb = new (await import('exceljs')).default.Workbook(); await wb.xlsx.load(x.bytes as never); const ws = wb.worksheets[0], col = (ws.getRow(3).values as string[]).indexOf('Wages')
    const b = await build('unapproved-hours'), cents = Number(table(b)[0].wages); expect(ws.getRow(4).getCell(col).value).toBe(cents / 100); expect(ws.getRow(5).getCell(col).value).toBeNull(); expect(ws.getRow(6).getCell(col + 1).value).toBe(1)
  })
  it('the CSV is still there, and is what you get when no kind is asked for', async () => { const c = await file('agreed-vs-rostered', 'csv'); expect(c.type).toContain('text/csv'); expect(c.bytes.toString('utf8')).toContain('Ana Last0,Part-time,20,11,-9,2') })
  it('35 people with long names fit the team sheet on one A4 page; a long list runs on and keeps every line', async () => {
    h.db.tables.staff_members = Array.from({ length: 35 }, (_, i) => person(i, { id: 's' + i, first_name: 'Maximiliana' + i, last_name: 'Papadopoulos-Fitzgerald' }))
    const one = await file('daily-team-sheet', 'pdf'), raw = one.bytes.toString('latin1'); expect(pages(one.bytes)).toBe(1); expect(raw.match(/\(Papadopoulos-Fitzgerald\) Tj|Papadopoulos-Fitzgerald\) Tj/g)).toHaveLength(35) /* a name is never cut in two */; expect(raw).toContain('/MediaBox [0 0 595 842]')
    const words = (await pdfText(one.bytes)).text; for (let i = 0; i < 35; i++) expect(words).toContain('Maximiliana' + i + ' ')
    // 35 fit at the ordinary size, so shrinking is only proved by a bigger team (without this line R6 did not go red).
    h.db.tables.staff_members = Array.from({ length: 60 }, (_, i) => person(i, { id: 's' + i })); const sixty = await file('daily-team-sheet', 'pdf'); expect(pages(sixty.bytes)).toBe(1); expect((await pdfText(sixty.bytes)).text).toContain('Last59')
    const b = await build('weekly-roster'), many = { ...b.result, rows: Array.from({ length: 200 }, (_, n) => b.result.rows[0].map((c, i) => (i ? c : { v: 'Line' + n + 'x', unknown: 0 }))) }
    const long = reportPdf({ title: 'Long', under: '', result: many, notes: [] }), text = (await pdfText(long)).text; expect(pages(long)).toBeGreaterThan(3); for (let n = 0; n < 200; n++) expect(text).toContain('Line' + n + 'x')
  })
  it('names with accents, brackets and other alphabets do not break the file, and it says when a letter could not be drawn', async () => {
    Object.assign(h.db.tables.staff_members[0], { first_name: 'Zoë (Zo)', last_name: 'Nguyễn' }); Object.assign(h.db.tables.staff_members[1], { first_name: '李', last_name: 'Wei' })
    const words = (await pdfText((await file('daily-team-sheet', 'pdf')).bytes)).text; expect(words).toContain('Zoë (Zo) Nguyen'); expect(words).toContain('? Wei'); expect(words.replace(/\s+/g, ' ')).toContain('stands for a letter this file cannot draw')
  })
  it('nothing on record is a file that says so', async () => { h.db.tables.staff_leave = []; expect((await pdfText((await file('leave-calendar', 'pdf')).bytes)).text).toContain('Nothing on record for this.') })
})
