import { beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-2 B6 and B7 — who may have an open shift, and money details that wait for the owner. Same strict small database as chat.test.ts.
 * MUTATION CHECKS (each red, see RUN-TEAM-2.md): ignore the shift's certificate; let an under-18 be given a shift automatically; leave the
 * other claims open; write a new account straight to the record; confirm whatever is stored now; show the new phone number to ring;
 * keep the full account number after deciding; text without the owner's switch.
 */
const h = vi.hoisted(() => ({ texts: [] as Array<{ to: string; body: string }>, cost: { s1: 20000, s2: 18000, s3: 15000 } as Record<string, number | null>, owner: true, step: false, audit: [] as unknown[] }))
vi.mock('@/lib/supabase-admin', async () => { const m = await import('./test-db'); return { supabaseAdmin: { from: m.from, storage: m.storage } } })
vi.mock('@/lib/supabase-server', async () => { const m = await import('./test-db'); return { createServerSupabaseClient: () => ({ from: m.from, auth: { getUser: async () => ({ data: { user: { id: h.owner ? 'owner1' : 'u1' } } }) } }) } })
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (to: string, body: string) => { h.texts.push({ to, body }); return { ok: true } } }))
vi.mock('@/lib/audit', () => ({ logAuditEvent: async (_s: unknown, p: unknown) => { h.audit.push(p); return { error: null } } }))
vi.mock('@/lib/auth/step-up', () => ({ hasValidStepUp: () => h.step, stepUpRequired: () => new Response('{"error":"step_up_required"}', { status: 428 }) }))
vi.mock('./cover', async o => ({ ...(await o<typeof import('./cover')>()), costFor: async (_b: string, _g: unknown, ids: string[]) => new Map(ids.map(i => [i, h.cost[i] ?? null])) }))
vi.mock('./roster', async o => ({ ...(await o<typeof import('./roster')>()), hydrateShiftCosts: async (s: unknown) => s }))
import { ageOn, blockers, cautions, NO_RULE, type Standing } from './open-rules'
import { bidsFor } from './open-rules-store'
import { createRequest } from './shift-requests-store'
import { loadFacts } from './notices-store'
import { ownerDrafts, staffDrafts } from './notices'
import { askBank, askSuper, checkBank, decideMoney, moneyRequests, myDetails, saveDetails, saveTaxForm, trusted, withdraw } from './self-service'
import { saveBankText, saveOpenRule } from './team-settings'
import { POST as openRoute } from '@/app/api/staff/open-shifts/route'
import { POST as decide } from '@/app/api/staff/money-details/route'
import { B, db, seed, type Row } from './test-db'

const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10), O = 'open1'
const person = (id: string) => db.t.staff_members.find(p => p.id === id)!, own = (id: string) => person(id).custom_fields as Record<string, Row>
beforeEach(() => {
  seed(); h.texts = []; h.owner = true; h.step = false; h.audit = []
  db.t.staff_shifts = [{ id: O, business_id: B, staff_member_id: null, staff_name: null, start_time: day + 'T01:00:00Z', end_time: day + 'T06:00:00Z', role: 'Barista', status: 'open', notes: null, break_minutes: 0 }]
  for (const p of db.t.staff_members) p.staff_member_skills = []
})
const rsa = (id: string, checked = true, expiry = '2099-01-01') => (db.t.staff_documents ??= []).push({ id: 'd' + id, business_id: B, staff_id: id, document_type: 'rsa', document_name: 'RSA', file_url: null, expiry_date: expiry, is_verified: checked, uploaded_at: '2026-01-01' })
const claim = (id: string, message?: string) => createRequest(B, id, { kind: 'claim', shift_id: O, message })

describe('who may have an open shift', () => {
  const p: Standing = { skills: [], docs: [], born: '2000-01-01', hours_week: 0, on_call: false }, s = { day: '2026-12-28', hours: 5 }
  it('a birthday that has not come yet does not count', () => { expect(ageOn('2008-12-28', '2026-12-28')).toBe(18); expect(ageOn('2008-12-29', '2026-12-28')).toBe(17) })
  it('a certificate has to be current on the day of the shift, not today', () => {
    const r = { ...NO_RULE, cert: 'rsa' }
    expect(blockers(r, { ...p, docs: [{ type: 'rsa', expiry: '2026-12-27', checked: true }] }, s.day)).toEqual(['it needs a current RSA certificate'])
    expect(blockers(r, { ...p, docs: [{ type: 'rsa', expiry: '2026-12-28', checked: true }] }, s.day)).toEqual([])
  })
  it('what a person has to look at', () => {
    expect(cautions(NO_RULE, p, s, 10000)).toEqual([])
    expect(cautions({ ...NO_RULE, max_cost_cents: 9000 }, { ...p, hours_week: 35, born: null }, s, 10000)).toEqual(['would be 40 h that week', 'age is not on file', 'costs $100, over your $90 limit'])
    expect(cautions(NO_RULE, { ...p, born: '2010-01-01' }, s, null)).toEqual(['under 18: check the hours rules in your state', 'cost unknown: no pay rate on file'])
  })
  it('someone without the certificate cannot ask and is not told about it; the rest can', async () => {
    await saveOpenRule(B, [O], { ...NO_RULE, cert: 'rsa' }, [O]); rsa('s1')
    expect(await claim('s2')).toMatchObject({ ok: false, error: expect.stringContaining('it needs a current RSA certificate') })
    expect(await claim('s1')).toMatchObject({ ok: true, waiting_on: ['your manager picks who gets this one'] })
    const f = await loadFacts(B); expect(staffDrafts(f, 's2', new Map()).filter(d => d.kind === 'open')).toEqual([])
    expect(staffDrafts(f, 's1', new Map()).filter(d => d.kind === 'open')).toHaveLength(1)
  })
  it('the owner sees everyone who asked: nothing to look at first, then cost', async () => {
    for (const id of ['s1', 's2']) person(id).date_of_birth = '2000-01-01'
    await claim('s3'); await claim('s1', 'can stay later'); await claim('s2')
    const r = (await bidsFor(B, O))!
    expect(r.bids.map(b => [b.name, b.cost_cents, b.cautions.length])).toEqual([['Alex Wu', 18000, 0], ['Sam Lee', 20000, 0], ['Kim Ng', 15000, 1]])
    expect(r.cheapest_cents).toBe(15000); expect(r.bids[1].message).toBe('can stay later')
  })
  it('first who fits: it is theirs at once, others who asked are told, and it cannot go twice', async () => {
    person('s1').date_of_birth = '2000-01-01'
    await saveOpenRule(B, [O], { ...NO_RULE, auto: true }, [O])
    person('s2').date_of_birth = '2010-06-01'
    expect(await claim('s2')).toMatchObject({ ok: true, waiting_on: ['under 18: check the hours rules in your state'] })
    expect(await claim('s1')).toMatchObject({ ok: true, got_it: true })
    expect(db.t.staff_shifts[0].status).toBe('filled')
    expect(db.t.pos_rosters.flatMap(r => r.shifts as Row[]).map(s => [s.id, s.staff_member_id])).toEqual([[O, 's1']])
    expect(db.t.shift_swaps.map(r => [r.requester_id, r.status, JSON.parse(String(r.notes)).closed])).toEqual([['s2', 'declined', 'filled'], ['s1', 'approved', 'approved']])
    expect(staffDrafts(await loadFacts(B), 's2', new Map()).filter(d => d.kind === 'answer')[0].body).toContain('went to someone else')
    expect(await claim('s3')).toMatchObject({ ok: false, status: 404 })
  })
})

describe('MS-OFF-SWITCH: “first who fits” is chosen on the shift itself', () => {
  it('on, it is theirs; off, it waits for the owner and stays open', async () => {
    person('s1').date_of_birth = '2000-01-01'; person('s2').date_of_birth = '2000-01-01'
    const make = async (auto: boolean) => { const r = await (openRoute as (r: Request) => Promise<Response>)(new Request('http://t', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ date: day, start: auto ? '12:00' : '18:00', end: auto ? '15:00' : '21:00', role: 'Barista', people: 1, rule: { auto } }) })), j = await r.json() as { ids?: string[] }; expect(r.status, JSON.stringify(j)).toBe(201); return j.ids![0] }
    const yes = await make(true), no = await make(false)
    expect(await createRequest(B, 's1', { kind: 'claim', shift_id: yes })).toMatchObject({ ok: true, got_it: true })
    const was = JSON.stringify(db.t.pos_rosters), r = await createRequest(B, 's2', { kind: 'claim', shift_id: no }); expect(r).toMatchObject({ ok: true, waiting_on: ['your manager picks who gets this one'] }); expect(JSON.stringify(db.t.pos_rosters)).toBe(was); expect(db.t.staff_shifts.find(s => s.id === no)!.status).toBe('open')
  })
})

describe('details a person keeps themselves', () => {
  it('saves everyday ones, never pay, and a birth date only once', async () => {
    expect(await saveDetails(B, 's1', { mobile: '0400 000 111', pay_rate_cents: 99999, status: 'x', bank_bsb: '1', date_of_birth: '2001-02-03' })).toEqual({ ok: true })
    expect(person('s1')).toMatchObject({ mobile: '0400 000 111', pay_rate_cents: 3000, status: 'active', date_of_birth: '2001-02-03' }); expect(person('s1').bank_bsb).toBeUndefined()
    expect(await saveDetails(B, 's1', { date_of_birth: '1990-01-01' })).toMatchObject({ ok: false, error: expect.stringContaining('already on file') })
    expect(await saveDetails(B, 's1', { mobile: 'hello' })).toMatchObject({ ok: false })
  })
  it('keeps what other screens store in the same place', async () => {
    person('s1').custom_fields = { hr: { week_hours: 30, permissions: ['run_pay'] } }
    await askSuper(B, 's1', { name: 'Hostplus', usi: 'HOS0100AU000', member_number: '555123' }); const at = String(own('s1').super_change.asked_at)
    await decideMoney(B, 's1', 'super', true, at)
    expect(own('s1').hr).toEqual({ week_hours: 30, permissions: ['run_pay'], super_fund: { name: 'Hostplus', usi: 'HOS0100AU000', member_number: '555123' } })
    expect(own('s1').super_change).toMatchObject({ status: 'confirmed', member_number: '•••123' })
  })
})
describe('a new bank account waits for the owner', () => {
  const NEW = { name: 'Sam Lee', bsb: '062-000', account: '12345678' }
  beforeEach(() => Object.assign(person('s1'), { mobile: '0400 000 001', bank_account_name: 'Sam', bank_bsb: '063-000', bank_account_number: '87654321' }))
  const post = async (b: unknown) => (await (decide as (r: Request) => Promise<Response>)(new Request('http://x', { method: 'POST', body: JSON.stringify(b) }))).status
  it('nothing changes until then; the person and the owner are both told', async () => {
    expect(await askBank(B, 's1', NEW)).toEqual({ ok: true })
    expect(person('s1')).toMatchObject({ bank_bsb: '063-000', bank_account_number: '87654321' })
    const f = await loadFacts(B)
    expect(staffDrafts(f, 's1', new Map()).find(d => d.kind === 'details')!.body).toContain('If this was not you')
    expect(ownerDrafts(f).find(d => d.kind === 'o_bank')!.body).toContain('It does not change until you confirm it')
    expect(JSON.stringify([...ownerDrafts(f), ...staffDrafts(f, 's1', new Map())])).not.toContain('12345678')
    expect(JSON.stringify(await myDetails(B, 's1'))).not.toMatch(/12345678|87654321/)
    expect(h.texts).toEqual([])
  })
  it('only the owner, only with a fresh proof it is them, and only the account they were shown', async () => {
    await askBank(B, 's1', NEW, new Date('2026-12-23T01:00:00Z')); const at = '2026-12-23T01:00:00.000Z', yes = { staff_id: 's1', what: 'bank', yes: true, asked_at: at }
    h.owner = false; expect(await post(yes)).toBe(403)
    h.owner = true; expect(await post(yes)).toBe(428)
    h.step = true
    await askBank(B, 's1', { ...NEW, account: '99887766' }, new Date('2026-12-23T02:00:00Z')) // swapped after the owner looked
    expect(await post(yes)).toBe(409); expect(person('s1').bank_account_number).toBe('87654321')
    expect(await post({ ...yes, asked_at: '2026-12-23T02:00:00.000Z' })).toBe(200)
    expect(person('s1')).toMatchObject({ bank_account_name: 'Sam Lee', bank_bsb: '062-000', bank_account_number: '99887766' })
    expect(own('s1').bank_change).toMatchObject({ status: 'confirmed', account: '•••766' })
    expect(JSON.stringify(h.audit)).not.toContain('99887766'); expect(h.audit).toHaveLength(1)
  })
  it('a phone changed first does not help a thief: the owner is given the old number, and so is the text', async () => {
    await saveBankText(B, true, '')
    await saveDetails(B, 's1', { mobile: '0499 999 999' }); await askBank(B, 's1', NEW)
    const [r] = await moneyRequests(B)
    expect(r.ring).toBe('0400 000 001'); expect(r.warnings[0]).toContain('changed 0 days ago')
    expect(h.texts).toEqual([{ to: '0400 000 001', body: 'Hi Sam, someone asked to change the bank account your Sip pay goes to. It has not changed yet. If this was not you, tell your manager in person today.' }])
    expect(trusted([{ mobile: 'a', email: null, at: '2026-01-01T00:00:00Z' }], { mobile: 'now', email: null }, new Date('2026-12-23'))).toEqual({ mobile: 'now', email: null, changed_at: null })
  })
  it('refused or taken back, nothing changed', async () => {
    await askBank(B, 's1', NEW); expect(await withdraw(B, 's1', 'bank')).toEqual({ ok: true }); expect(await moneyRequests(B)).toEqual([])
    await askBank(B, 's1', NEW); await decideMoney(B, 's1', 'bank', false, String(own('s1').bank_change.asked_at)); expect(person('s1').bank_account_number).toBe('87654321')
    expect(await askBank(B, 's1', { name: 'Sam', bsb: '063000', account: '87654321' })).toMatchObject({ error: 'Your pay already goes to that account.' })
    for (const x of [{ ...NEW, bsb: '12' }, { ...NEW, account: '000000' }, { ...NEW, name: '' }]) expect(checkBank(x).ok).toBe(false)
  })
})
it('the tax questions: no number kept, a non-resident cannot claim the threshold, and pay changes only when the owner applies it', async () => {
  person('s1').tax_free_threshold = true
  expect(await saveTaxForm(B, 's1', { residency: 'foreign', threshold: true, study_loan: false, agree: true })).toMatchObject({ ok: false })
  expect(await saveTaxForm(B, 's1', { residency: 'foreign', threshold: false, study_loan: true, agree: true })).toEqual({ ok: true })
  expect(person('s1').tax_free_threshold).toBe(true)
  const [r] = await moneyRequests(B); expect(r.warnings).toHaveLength(2)
  await decideMoney(B, 's1', 'tax', true, r.tax!.declared_at)
  expect(person('s1').tax_free_threshold).toBe(false); expect(person('s1').tax_file_number).toBeUndefined(); expect(await moneyRequests(B)).toEqual([])
})
