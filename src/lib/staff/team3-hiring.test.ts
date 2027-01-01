import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 item 7 — hiring. The promise under test: a person decides. Nothing scores, sorts, closes or turns down an applicant,
 * whatever they answer; protected subjects are stopped before they are asked, weighed or sent to a model.
 * MUTATION CHECK (RUN-TEAM-3.md): letting a quote through that the applicant never wrote, and sending unfiltered text, each
 * turned a test red.
 */
const model = vi.hoisted(() => ({ calls: [] as Array<Record<string, any>>, reply: { rows: [] as unknown[] } }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => BID }))
vi.mock('@/lib/ai/gateway', () => ({ callModel: async (r: Record<string, any>) => { model.calls.push(r); return { ok: true, data: model.reply } } }))
vi.mock('@/lib/security/turnstile', () => ({ requireTurnstile: async () => null }))
vi.mock('@/lib/security/rate-limit', () => ({ clientIp: () => '203.0.113.9', rateLimit: async () => ({ allowed: true, retryAfter: 0, remaining: 9 }), tooManyRequests: () => new Response(null, { status: 429 }) }))

import { reset, rowsOf, state, files } from './team3-fake-db'
import { checkSummary, gapFit, gapSlots, protectedTopic, safeText, STAGES } from './hiring'
import { publicJobs } from './hiring-store'
import { GET, POST, PUT } from '@/app/api/staff/hiring/route'
import { GET as fileGet } from '@/app/api/staff/hiring/file/route'
import { POST as applyPost } from '@/app/api/public/jobs/[slug]/route'
import { GET as myGet, POST as myPost } from '@/app/api/public/jobs/my/[token]/route'

const BID = '11111111-1111-4111-8111-111111111111'
type J = Record<string, any>
const own = async (b: J) => { const r = await POST(new Request('http://t', { method: 'POST', body: JSON.stringify(b) })); return { status: r.status, j: await r.json() as J } }
const put = async (b: J) => (await PUT(new Request('http://t', { method: 'PUT', body: JSON.stringify(b) }))).status
const view = async () => await (await GET(new Request('http://t'))).json() as J
const JOB = { action: 'save_job', title: 'Barista', kind: 'casual', about: 'Coffee', pay_from_cents: 3200, pay_to_cents: null, criteria: ['Has made coffee in a busy cafe', 'Can open on Saturdays'], questions: ['Tell us about a busy shift'], over_18: false, open: true }
const apply = async (over: J = {}, file?: Uint8Array) => {
  const f = new FormData(), v = await view()
  for (const [k, x] of Object.entries({ job_id: v.jobs[0].id, name: 'Priya Nair', email: 'priya@example.com', phone: '0400 000 000', about: 'I made coffee for two years at a busy cafe.', available: 'sat-am,sat-pm', answers: '{}', work_ok: 'yes', ...over })) f.set(k, String(x))
  if (file) f.set('file', new Blob([file as BlobPart]), 'cv.pdf')
  const r = await applyPost(new Request('http://t', { method: 'POST', body: f }), { params: { slug: 'sip' } })
  return { status: r.status, j: await r.json() as J }
}
const my = async (link: string, b?: J) => { const c = { params: { token: link.split('/my/')[1] } }, r = b ? await myPost(new Request('http://t', { method: 'POST', body: JSON.stringify(b) }), c) : await myGet(new Request('http://t'), c); return { status: r.status, j: await r.json() as J } }
const open = async () => { await put({ on: true }); await own(JOB) }

beforeEach(() => {
  process.env.MANAGER_TOKEN_SECRET = 'test-secret-team3'; model.calls = []; model.reply = { rows: [] }
  vi.useFakeTimers({ now: new Date('2026-12-24T01:00:00Z'), toFake: ['Date'] })
  reset({ businesses: [{ id: BID, user_id: 'u-owner', name: 'Sip', trading_name: 'Sip Cafe', slug: 'sip', is_active: true, industry: 'cafe', suburb: 'Fitzroy' }], staff_members: [], pos_rosters: [], staff_shifts: [
    { id: 's1', business_id: BID, staff_member_id: null, status: 'open', start_time: '2026-12-25T20:00:00Z', end_time: '2026-12-26T01:00:00Z', role: 'Barista' },   // Sat 26 Dec, 7am to 12 noon
    { id: 's2', business_id: BID, staff_member_id: null, status: 'open', start_time: '2026-12-28T06:00:00Z', end_time: '2026-12-28T10:00:00Z', role: null },        // Mon 28 Dec, 5pm to 9pm
  ] })
})

describe('off until the owner switches it on', () => {
  it('has no public page and takes no application', async () => {
    await own(JOB)
    expect(await publicJobs('sip')).toBeNull(); expect((await apply()).status).toBe(404)
    await put({ on: true }); expect((await publicJobs('sip'))?.jobs).toHaveLength(1); expect((await apply()).status).toBe(201)
    const id = (await view()).jobs[0].id; await own({ ...JOB, id, open: false }); expect((await apply()).status).toBe(404)
  })
})

it('knows the lowest adult rate of the award, so a job ad under it is seen', async () => {
  const f = (await view()).floors as Array<{ cents: number }>
  expect(f.length).toBeGreaterThan(0); for (const x of f) { expect(x.cents).toBeGreaterThan(2400); expect(x.cents).toBeLessThan(3000) }
})

describe('a person decides', () => {
  it('no answer closes an application or changes where it sits', async () => {
    await open(); await own({ ...JOB, id: (await view()).jobs[0].id, over_18: true })
    await apply({ name: 'First One', work_ok: 'no', over_18: 'no', available: '', about: '' }); vi.setSystemTime(new Date('2026-12-24T02:00:00Z')); await apply({ name: 'Second One', over_18: 'yes' })
    const a = (await view()).applications
    expect(a.map((x: J) => [x.name, x.stage])).toEqual([['First One', 'new'], ['Second One', 'new']])
    expect(a.map((x: J) => x.fit)).toEqual([{ fits: 0, of: 2 }, { fits: 1, of: 2 }])   // the better match is still second
  })
  it('keeps no score anywhere', async () => { await open(); await apply(); expect(JSON.stringify((await view()).applications)).not.toMatch(/score|rank|rating/i) })
  it('has no timer, no bulk action and one hand-pressed way to turn someone down, with a reason', async () => {
    const fs = await import('node:fs'), src = ['src/lib/staff/hiring-store.ts', 'src/app/api/staff/hiring/route.ts', 'src/app/api/public/jobs/[slug]/route.ts', 'src/app/api/public/jobs/my/[token]/route.ts'].map(f => fs.readFileSync(f, 'utf8')).join('\n')
    expect(src.match(/stage: 'not_going_ahead'/g)).toHaveLength(1); expect(src).not.toMatch(/app_ids|sendSMS|resend/i)
    expect(fs.readdirSync('src/app/api/cron').filter(d => /hiring|applic/.test(d))).toEqual([])
    await open(); await apply(); const id = (await view()).applications[0].id
    expect((await own({ action: 'not_going_ahead', app_id: id, reason: '', tell: true })).status).toBe(400)
    expect((await own({ action: 'not_going_ahead', app_id: id, reason: 'Too old for the team', tell: true })).j.error).toMatch(/age/)
    expect((await view()).applications[0].stage).toBe('new')
    expect((await own({ action: 'not_going_ahead', app_id: id, reason: 'Has not made coffee before', tell: true })).status).toBe(200)
    expect(rowsOf('audit_logs').at(-1)).toMatchObject({ action: 'team.hiring', user_id: 'u-owner', metadata: { what: 'Not going ahead' } })
  })
  it('a step that cannot be logged does not happen', async () => { await open(); await apply(); const id = (await view()).applications[0].id; state.fail = t => (t === 'audit_logs' ? 'down' : null); expect((await own({ action: 'shortlist', app_id: id })).status).toBe(500); state.fail = null; expect((await view()).applications[0].stage).toBe('new') })
})

describe('what may not be asked or weighed', () => {
  it.each(['How old are you?', 'Do you have kids?', 'What country were you born in?', 'Any health problems?', 'Young and energetic', 'Are you married?', 'What is your religion?', 'What visa are you on?', 'Female preferred', 'Are you in a union?'])('stops “%s”', q => { expect(protectedTopic(q)).toBeTruthy() })
  it.each(['Makes a great flat white', 'Knows single origin coffee', 'Holds an RSA and is 18 or over', 'Follows health and safety rules', 'Worked in a family business', 'Has cooked in an Asian kitchen', 'Has a working with children check', 'Can lift 15 kg boxes', 'Can work early mornings', 'Looks after customers', 'Worked in aged care'])('lets “%s” through', q => { expect(protectedTopic(q)).toBeNull() })
  it('refuses the job, not just warns', async () => { expect((await own({ ...JOB, questions: ['How old are you?'] })).status).toBe(400); expect((await own({ ...JOB, criteria: ['Young team player'] })).status).toBe(400); expect((await view()).jobs).toHaveLength(0) })
})

describe('the summary', () => {
  const about = 'I made coffee for two years at a busy cafe. I am 52 years of age and have two kids. I can start at six.'
  it('is off by default, then sends only the list and their words: no name, contact or personal sentence', async () => {
    await open(); await apply({ about }); const id = (await view()).applications[0].id
    expect((await own({ action: 'summarise', app_id: id })).status).toBe(400); expect(model.calls).toHaveLength(0)
    await put({ ai_on: true })
    model.reply = { rows: [{ n: 1, quote: 'two years at a busy cafe', said: 'Has cafe experience.' }, { n: 2, quote: 'I love Saturdays', said: 'Keen on Saturdays.' }] }
    expect((await own({ action: 'summarise', app_id: id })).status).toBe(200)
    const sent = model.calls[0].userPrompt + model.calls[0].systemPrompt
    for (const x of ['Priya', 'priya@', '0400', '52 years', 'two kids']) expect(sent).not.toContain(x)
    expect(model.calls[0]).toMatchObject({ businessId: BID, agentKey: 'hiring_summary' })
    const a = (await view()).applications[0]
    expect(a.summary).toMatchObject({ left_out: true, rows: [{ quote: 'two years at a busy cafe' }, { quote: null, said: null }] })
    expect(a.stage).toBe('new')
    // MS-OFF-SWITCH: off again, and nothing is sent.
    await put({ ai_on: false }); model.calls.length = 0; expect((await own({ action: 'summarise', app_id: id })).status).toBe(400); expect(model.calls).toHaveLength(0)
  })
  it('drops an invented quote, a personal remark and anything off the list', () => {
    expect(checkSummary({ rows: [{ n: 1, quote: 'ten years', said: 'x' }, { n: 2, quote: 'a busy cafe', said: 'Seems too old' }, { n: 9, quote: 'a busy cafe', said: 'y' }], score: 9 }, ['A', 'B'], 'I worked at a busy cafe')).toEqual([{ criterion: 'A', said: null, quote: null }, { criterion: 'B', said: null, quote: null }])
    expect(safeText('I am a fast learner. I am pregnant.')).toEqual({ text: 'I am a fast learner.', left_out: true })
  })
})

describe('from applying to the team', () => {
  it('interview, trial, offer, hired; the applicant sees their side and none of the owner’s', async () => {
    await open(); const { j } = await apply({}, new Uint8Array([0x25, 0x50, 0x44, 0x46, 1])), link = j.link as string, id = (await view()).applications[0].id
    expect(files.size).toBe(1); expect((await fileGet(new Request('http://t?id=' + id))).status).toBe(307)
    await own({ action: 'note', app_id: id, text: 'Private note' }); await own({ action: 'interview', app_id: id, times: ['2026-12-29T10:00', '2026-12-29T11:00'], place: 'In store' })
    expect((await my(link, { action: 'pick_time', time: '2026-12-30T10:00' })).status).toBe(409)
    expect((await my(link, { action: 'pick_time', time: '2026-12-29T10:00' })).j.stage_words).toMatch(/booked/)
    expect(JSON.stringify((await my(link)).j)).not.toContain('Private note')
    expect((await own({ action: 'trial', app_id: id, start: '2026-12-30T09:00', end: '2026-12-30T08:00', rate_cents: 3200, place: 'In store' })).status).toBe(400)
    await own({ action: 'trial', app_id: id, start: '2026-12-30T09:00', end: '2026-12-30T12:00', rate_cents: 3200, place: 'In store' }); await my(link, { action: 'trial', answer: 'yes' })
    await own({ action: 'offer', app_id: id, position: 'Barista', kind: 'casual', start_date: '2027-01-04', rate_cents: 3300, words: '' })
    expect((await my(link, { action: 'offer', answer: 'yes' })).status).toBe(200); expect((await my(link, { action: 'offer', answer: 'no' })).status).toBe(409)
    expect((await own({ action: 'added', app_id: id, staff_member_id: 'someone-else' })).status).toBe(404)
    rowsOf('staff_members').push({ id: 'sm1', business_id: BID }); await own({ action: 'added', app_id: id, staff_member_id: 'sm1' })
    expect((await view()).applications[0]).toMatchObject({ stage: 'hired', staff_member_id: 'sm1' })
  })
  it('gives one interview time to one person', async () => {
    await open(); const a = (await apply()).j.link, b = (await apply({ name: 'Bo Li', email: 'bo@example.com' })).j.link
    for (const x of (await view()).applications) await own({ action: 'interview', app_id: x.id, times: ['2026-12-29T10:00'], place: 'In store' })
    expect((await my(a, { action: 'pick_time', time: '2026-12-29T10:00' })).status).toBe(200); expect((await my(b, { action: 'pick_time', time: '2026-12-29T10:00' })).status).toBe(409)
  })
  it('lets them withdraw, and a decision they were not told about is not shown as told', async () => {
    await open(); const link = (await apply()).j.link, id = (await view()).applications[0].id
    await own({ action: 'not_going_ahead', app_id: id, reason: 'Cannot open on Saturdays', tell: false })
    const t = JSON.stringify((await my(link)).j); expect(t).not.toMatch(/not going ahead|Saturdays/)
    await own({ action: 'back_to_new', app_id: id }); expect((await my(link, { action: 'withdraw' })).status).toBe(200); expect((await own({ action: 'shortlist', app_id: id })).status).toBe(409)
  })
  it('refuses a file that is not what it says', async () => { await open(); expect((await apply({}, new Uint8Array([0x4d, 0x5a, 1, 2]))).status).toBe(400); expect((await view()).applications).toHaveLength(0) })
})

it('reads day parts off a shift', () => {
  expect(gapSlots({ start: '2026-12-26T07:00', end: '2026-12-26T12:00', role: null })).toEqual(['sat-am'])
  expect(gapSlots({ start: '2026-12-26T10:00', end: '2026-12-26T18:00', role: null })).toEqual(['sat-am', 'sat-pm', 'sat-eve'])
  expect(gapSlots({ start: '2026-12-26T18:00', end: '2026-12-27T01:00', role: null })).toEqual(['sat-eve'])
  expect(gapFit(['sat-am'], [])).toEqual({ fits: 0, of: 0 }); expect(STAGES).toContain('withdrawn')
})

describe('M169 — looking back on a hire', () => {
  const look = async (id: string) => { const r = await (await import('@/app/api/staff/hiring/look-back/route')).GET(new Request('http://t?id=' + id)); return { status: r.status, j: await r.json() as J } }
  it('sets what the owner wrote beside what happened, as facts, for a hire only', async () => {
    await open(); await apply(); const a = (await view()).applications[0]
    expect((await look(a.id)).status).toBe(409); expect((await look('nobody')).status).toBe(404)
    await own({ action: 'note', app_id: a.id, text: 'Calm with a queue' }); await own({ action: 'offer', app_id: a.id, position: 'Barista', kind: 'casual', start_date: '2026-12-24', rate_cents: 3200, words: '' })
    rowsOf('staff_members').push({ id: 'p1', business_id: BID, first_name: 'Priya', last_name: 'Nair', status: 'active', start_date: '2026-10-05', end_date: null }); await own({ action: 'added', app_id: a.id, staff_member_id: 'p1' })
    // A start date from before they applied is from an earlier time here: the offer's date is used.
    expect((await look(a.id)).j.look.started).toBe('2026-12-24')
    const doc = rowsOf('agent_settings').find(x => x.agent_type === 'team_hiring')!; (doc.config as J).apps[a.id].at = '2026-10-01T00:00:00Z'
    const r = await look(a.id); expect(r.status).toBe(200)
    expect(r.j.look).toMatchObject({ started: '2026-10-05', still_here: true, wrote: [{ text: 'Calm with a queue' }], shifts: { from: '2026-10-05', to: '2026-12-24', rostered: 0, worked: null, late: null, clock_ins: 0 } })
    expect(JSON.stringify(r.j)).not.toMatch(/score|rank|percent|rating/i)
    rowsOf('staff_members')[0].end_date = '2026-11-01'; expect((await look(a.id)).j.look).toMatchObject({ still_here: false, ended: '2026-11-01', shifts: { to: '2026-11-01' } })
    expect(JSON.stringify(await view())).not.toMatch(/look_back|still_here/) // the list of applicants carries none of it
  })
  it('is the owner’s only', async () => { state.user = null; expect((await look('x')).status).toBe(401) })
})
