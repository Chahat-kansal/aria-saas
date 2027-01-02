/** M92 — one customer's data. Pretend rows only. MUTATION CHECKS: docs/aria/RUN-MS-SOLID.md. */
import fs from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'

const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, owner: true, stepped: true }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: (r: Request, c: unknown, b: unknown) => unknown) => (r: Request) => f(r, {}, { userId: 'u1', businessId: 'b1' }) }))
vi.mock('@/lib/access/membership', () => ({ resolveMembership: async () => ({ is_owner: h.owner, role: h.owner ? 'owner' : 'manager' }) }))
vi.mock('@/lib/auth/step-up', async () => { const { NextResponse } = await import('next/server'); return { hasValidStepUp: () => h.stepped, stepUpRequired: () => NextResponse.json({ error: 'step_up_required' }, { status: 428 }) } })
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: vi.fn(async () => ({})) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: vi.fn() }))
import { recordDataExport } from '@/lib/security/export-watch'
import { exportPerson, find, look, removePerson, waysToWrite, without, type Who } from './person'
import { NOT_A_CUSTOMER, PARTS, RECORDS, TEXTS } from './person-parts'
import { POST } from '@/app/api/customers/privacy/route'

type Row = Record<string, unknown>
const SAM = '11111111-1111-4111-8111-111111111111', MIA = '22222222-2222-4222-8222-222222222222', CRM = '33333333-3333-4333-8333-333333333333', OLD = '44444444-4444-4444-8444-444444444444'
const who: Who = { kind: 'customer', id: SAM }, NOW = Date.parse('2026-12-20T00:00:00Z')
const rows = (t: string) => (h.db.tables[t] ?? []) as Row[]
const b = (r: Row) => ({ business_id: 'b1', ...r })
beforeEach(() => {
  h.owner = true; h.stepped = true; vi.stubEnv('ARIA_PERSON_REMOVAL', 'on')
  h.db = memoryDb({
    pos_customers: [b({ id: SAM, name: 'Sam Rivers', phone: '+61400111222', email: 'sam@example.com', deleted_at: null, merged_into: null, loyalty_identity_id: 'li1', current_balance_cents: 0 }), b({ id: OLD, name: 'S Rivers', phone: null, email: null, deleted_at: '2026-01-01', merged_into: SAM }), b({ id: MIA, name: 'Mia Chen', phone: '+61400999888', email: null, deleted_at: null, merged_into: null }), { id: 'other-shop', business_id: 'b2', name: 'Sam Rivers', phone: '+61400111222', deleted_at: null }],
    customers: [b({ id: CRM, name: 'Sam R', phone: '0400111222', email: null })],
    pos_sales: [b({ id: 's1', customer_id: SAM, customer_name: 'Sam', customer_phone: null, total_amount: 12, status: 'completed' }), b({ id: 's2', customer_id: null, customer_name: 'Sam', customer_phone: '0400 111 222', total_amount: 9, status: 'completed' }), b({ id: 's3', customer_id: MIA, customer_name: 'Mia', customer_phone: null, total_amount: 5, status: 'completed' })],
    bookings: [b({ id: 'past', customer_id: CRM, customer_name: 'Sam', customer_phone: '0400111222', booking_date: '2026-11-01', status: 'completed', notes: 'window' }), b({ id: 'next', customer_id: null, customer_name: 'Sam', customer_phone: '+61400111222', booking_date: '2026-12-30', status: 'confirmed' }), b({ id: 'mias', customer_id: null, customer_name: 'Mia', customer_phone: '+61400999888', booking_date: '2026-11-01', status: 'completed' })],
    pos_loyalty_transactions: [b({ id: 'l1', customer_id: SAM }), b({ id: 'l2', customer_id: OLD }), b({ id: 'l3', customer_id: MIA })],
    loyalty_referrals: [b({ id: 'r1', referrer_customer_id: MIA, referred_customer_id: SAM })],
    sms_send_log: [b({ id: 'm1', to_number: '+61400111222', body: 'Hi Sam' }), { id: 'm2', business_id: 'b2', to_number: '+61400111222' }], sms_suppression: [b({ id: 'x1', phone: '+61400111222' })],
    reviews: [b({ id: 'v1', customer_id: CRM, customer_name: 'Sam' })],
    community_member_loyalty_links: [b({ id: 'k1', member_id: 'mem1', customer_id: SAM })], community_members: [{ id: 'mem1', nickname: 'sammy' }], community_follows: [b({ id: 'f1', member_id: 'mem1' }), { id: 'f2', business_id: 'b2', member_id: 'mem1' }],
    community_posts: [b({ id: 'post1' }), { id: 'post2', business_id: 'b2' }], community_post_engagement: [{ id: 'e1', post_id: 'post1', member_id: 'mem1' }, { id: 'e2', post_id: 'post2', member_id: 'mem1' }], loyalty_identity: [{ id: 'li1', phone: '+61400111222' }],
    invoices: [b({ id: 'i1', customer_id: CRM, status: 'paid', issue_date: '2026-03-01', bill_to_name: 'Sam' }), b({ id: 'i2', customer_id: CRM, status: 'paid', issue_date: '2019-03-01', bill_to_name: 'Sam' })],
    aria_business_memory: [b({ id: 'a1', content: 'Sam Rivers likes oat milk' }), b({ id: 'a2', content: 'Busy on Fridays' })],
    aria_conversations: [b({ id: 'c1', title: 'About Sam Rivers', messages: [{ role: 'user', content: 'Text sam rivers on 0400111222' }, { role: 'assistant', content: 'Sam Riversdale is another person' }] })],
    agent_settings: [{ business_id: 'b1', agent_type: 'booking_waitlist', config: { on: true, mode: 'ask', minutes: 10, list: [{ id: 'w1', kind: 'door', name: 'Sam', phone: '+61400111222', party: 2, date: '2026-12-20', time: null, state: 'waiting', offer: null }, { id: 'w2', kind: 'door', name: 'Mia', phone: '+61400999888', party: 2, date: '2026-12-20', time: null, state: 'waiting', offer: null }] }, updated_at: '2026-12-20T00:00:00.000Z' }],
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })
const go = async (w: Who = who, over: { word?: string; seen?: string } = {}) => removePerson('b1', 'u1', w, { word: 'REMOVE', seen: (await look('b1', w, NOW)).seen, ...over }, NOW)
/** The pretend database makes an empty table when one is read. */
const dump = () => JSON.stringify(Object.entries(h.db.tables).filter(([, r]) => r.length))

describe('nothing is missed', () => {
  const schema = JSON.parse(fs.readFileSync('scripts/db-shape/schema.json', 'utf8')) as Record<string, { c: string[]; nn?: string[] }>
  it('every table with a customer, phone or email in it is on a list', () => {
    const told = new Set([...PARTS, ...RECORDS, ...TEXTS].map(p => p.table))
    const sign = /^(loyalty_)?customer_id$|^(customer|visitor|recipient|receipt|bill_to|to|advertiser|contact|notify|referrer_customer|referred_customer)_(name|phone|email|number|id)$|(^|_)(phone|email)$|^recipients?$|^(reviewer|author)_name$|^member_id$|^loyalty_identity_id$|^visitor_id$|^email_sent_to$|^invitee_email$/
    const not = /^(warehouse_|visa_|immigration|staff_|supplier|team_|admin_|backup_|payslips|payroll|aria_marketing|encryption)/
    const missing = Object.entries(schema).filter(([t, v]) => Array.isArray(v?.c) && !not.test(t) && !told.has(t) && !(t in NOT_A_CUSTOMER) && v.c.some(c => sign.test(c))).map(([t, v]) => `${t}: ${v.c.filter(c => sign.test(c))}`)
    expect(missing).toEqual([])
  })
  it('every column named is there, and nothing that must have a value is emptied', () => {
    for (const p of [...PARTS, ...RECORDS]) {
      const t = schema[p.table]; expect(t, p.table).toBeTruthy()
      for (const c of [...p.by.map(x => x[0]), ...Object.keys(p.set ?? {}), ...(p.cols ?? []), ...(p.shop === null ? [] : [p.shop ?? 'business_id']), ...(p.through ? [p.through[0]] : []), 'id']) expect(t.c, `${p.table}.${c}`).toContain(c)
      for (const [c, v] of Object.entries(p.set ?? {})) if (v === null) expect(t.nn ?? [], `${p.table}.${c}`).not.toContain(c)
      if (p.only) for (const [c] of p.by) expect(t.nn ?? []).not.toContain(c)
      if (p.shop === null && p.do !== 'keep') expect(p.through || p.by.every(x => x[1] === 'customer'), p.table + ' has no shop column').toBeTruthy()
    }
    for (const t of TEXTS) for (const c of [...t.cols, 'id', 'business_id']) expect(schema[t.table].c, `${t.table}.${c}`).toContain(c)
  })
  it('the tables the database refuses to delete from are never deleted from', () => {
    for (const t of ['pos_sales', 'pos_sale_items', 'pos_customers', 'pos_products', 'aria_conversations', 'aria_autopilot_actions', 'aria_ai_calls', 'pos_shift_reports', 'businesses']) { expect([...PARTS, ...RECORDS].find(p => p.table === t)?.do).not.toBe('delete'); expect(TEXTS.find(x => x.table === t)?.do).not.toBe('delete') }
  })
})

describe('finding', () => {
  it('by name, or by the number however it is typed, one line for one person', async () => {
    expect((await find('b1', 'rivers')).map(f => f.who)).toEqual([who])
    expect((await find('b1', '0400 111 222')).map(f => f.who)).toEqual([who])
    expect((await find('b1', '0400 555 555')).map(f => f.from)).toEqual(['Only this number or address'])
    await expect(find('b1', 'sa')).rejects.toThrow(/three/)
  })
  it('the ways a number is written', () => { expect(waysToWrite('0400 111 222')).toEqual(expect.arrayContaining(['+61400111222', '0400111222', '0400 111 222', '61400111222'])) })
})

describe('the list', () => {
  it('reads only', async () => { const was = dump(); await look('b1', who, NOW); await exportPerson('b1', who, NOW); expect(dump()).toBe(was) })
  it('says what goes, what stays, and why', async () => {
    const l = await look('b1', who, NOW), of = (label: string) => l.lines.filter(x => x.label === label).map(x => [x.count, x.what, x.why])
    expect(of('Points and stamps')).toEqual([[2, 'removed', null]]); expect(of('Sales')).toEqual([[2, 'name taken off', 'The sale itself stays, for tax.']])
    expect(of('Bookings')).toEqual([[1, 'name taken off', null], [1, 'stays', 'They have a booking coming up. Cancel it first, or remove them after it.']])
    expect(of('Invoices')).toEqual([[1, 'name taken off', null], [1, 'stays', 'Tax records are kept for 5 years.']])
    expect(of('Do-not-text list')[0][1]).toBe('stays'); expect(of('Waitlist')).toEqual([[1, 'removed', null]]); expect(of('Texts sent')).toEqual([[1, 'removed', null]])
    expect(of('Likes and comments on your posts')).toEqual([[1, 'removed', null]]); expect(l.holds).toEqual([])
  })
  for (const [name, put, said] of [
    ['they owe', () => { h.db.tables.pos_customer_transactions = [b({ id: 't', customer_id: SAM, amount_cents: 1250, transaction_type: 'charge', created_at: '2026-01-01' })] }, /They owe you A\$12\.50/],
    ['you owe', () => { h.db.tables.pos_customer_transactions = [b({ id: 't', customer_id: OLD, amount_cents: -500, transaction_type: 'payment', created_at: '2026-01-01' })] }, /You owe them A\$5\.00/],
    ['store credit', () => { h.db.tables.loyalty_preload_accounts = [b({ id: 'p', customer_id: SAM, balance: 20 })]; h.db.tables.pos_store_credits = [b({ id: 'q', customer_id: SAM, balance: 5, is_active: true })] }, /A\$25\.00 of store credit/],
    ['a layby', () => { h.db.tables.pos_laybys = [b({ id: 'y', customer_id: SAM, status: 'active' })] }, /layby is not finished/],
  ] as Array<[string, () => void, RegExp]>) it(`money open (${name}): the name stays, the rest goes`, async () => {
    put(); const l = await look('b1', who, NOW); expect(l.holds.join()).toMatch(said)
    const r = await go(); expect(r.done).toBe(true); expect(rows('pos_customers').find(c => c.id === SAM)).toMatchObject({ name: 'Sam Rivers', deleted_at: null }); expect(rows('pos_loyalty_transactions').map(x => x.id)).toEqual(['l3'])
    expect(r.left.lines.find(x => x.label === 'Name, contact details and notes')?.why).toMatch(said)
  })
  it('a shared number: what is tied only to the number is left alone, and it says so', async () => {
    rows('pos_customers').find(c => c.id === MIA)!.phone = '0400111222'
    const l = await look('b1', who, NOW); expect(l.notes.join()).toMatch(/same phone number/); expect(l.lines.some(x => x.label === 'Texts sent')).toBe(false)
  })
  it('a short name is not searched for in what Aria wrote', async () => { rows('pos_customers')[0].name = 'Sam'; expect((await look('b1', who, NOW)).notes.join()).toMatch(/one short name/) })
})

describe('removing', () => {
  it('everywhere in this shop, nobody else, no other shop; the sales keep their money', async () => {
    const r = await go(); expect(r).toMatchObject({ done: true, failed: null })
    expect(rows('pos_customers').find(c => c.id === SAM)).toMatchObject({ name: 'Removed customer', phone: null, email: null, loyalty_identity_id: null }); expect(rows('pos_customers').find(c => c.id === SAM)!.deleted_at).toBeTruthy()
    expect(rows('customers')[0]).toMatchObject({ name: 'Removed customer', phone: null })
    expect(rows('pos_sales').map(s => [s.total_amount, s.customer_id, s.customer_name, s.customer_phone])).toEqual([[12, null, null, null], [9, null, null, null], [5, MIA, 'Mia', null]])
    expect(rows('bookings').map(x => x.customer_name)).toEqual([null, 'Sam', 'Mia']); expect(rows('loyalty_referrals')[0]).toMatchObject({ referrer_customer_id: MIA, referred_customer_id: null })
    expect(rows('sms_send_log').map(x => x.id)).toEqual(['m2']); expect(rows('sms_suppression')).toHaveLength(1); expect(rows('reviews')).toEqual([])
    expect(rows('community_follows').map(x => x.id)).toEqual(['f2']); expect(rows('community_post_engagement').map(x => x.id)).toEqual(['e2']); expect(rows('community_members')).toHaveLength(1); expect(rows('loyalty_identity')).toHaveLength(1)
    expect(rows('invoices').map(x => x.bill_to_name)).toEqual(['Sam', null]); expect(rows('aria_business_memory').map(x => x.id)).toEqual(['a2'])
    expect(rows('aria_conversations')[0]).toMatchObject({ title: 'About [removed]', messages: [{ content: 'Text [removed] on [removed]' }, { content: 'Sam Riversdale is another person' }] })
    expect((rows('agent_settings')[0].config as { list: Row[] }).list.map(w => w.id)).toEqual(['w2']); expect(rows('pos_customers').find(c => c.id === 'other-shop')!.phone).toBe('+61400111222')
    expect(await find('b1', 'rivers')).toEqual([])
  })
  it('is logged before and after, without the personal data', async () => {
    await go(); const log = rows('deletion_audit_log'); expect(log.map(l => l.action)).toEqual(['person_removal_started', 'person_removed'])
    expect(JSON.stringify(log)).not.toMatch(/sam|rivers|400 ?111|example\.com/i); expect((log[1].old_data as Row).planned).toMatchObject({ pos_sales: 2 })
  })
  it('not without the switch, the word, the list as it is now, or the log', async () => {
    const seen = (await look('b1', who, NOW)).seen, was = dump()
    vi.stubEnv('ARIA_PERSON_REMOVAL', ''); await expect(go()).rejects.toThrow(/not switched on/); vi.stubEnv('ARIA_PERSON_REMOVAL', 'on')
    await expect(go(who, { word: 'remove it' })).rejects.toThrow(/Type REMOVE/); await expect(go(who, { seen: 'x' })).rejects.toThrow(/Something changed/)
    h.db.failNext['deletion_audit_log.insert'] = 'down'; await expect(go()).rejects.toThrow(/log/); expect(dump()).toBe(was)
    rows('pos_loyalty_transactions').push(b({ id: 'new', customer_id: SAM })); await expect(go(who, { seen })).rejects.toThrow(/Something changed/)
  })
  it('stops when something fails, keeps the record findable, and finishes when pressed again', async () => {
    h.db.failNext['pos_sales.update'] = 'down'; const r = await go(); expect(r).toMatchObject({ done: false, failed: 'Sales' }); expect(rows('pos_customers')[0].name).toBe('Sam Rivers')
    expect(rows('deletion_audit_log').at(-1)!.action).toBe('person_removal_stopped'); expect((await go()).done).toBe(true); expect(rows('pos_sales')[0].customer_name).toBeNull()
  })
  it('a guest who was never a customer, by the number alone', async () => {
    h.db.tables.pos_customers = []; h.db.tables.customers = []
    await go({ kind: 'contact', contact: '0400 111 222' }); expect(rows('bookings')[0].customer_name).toBeNull(); expect(rows('sms_send_log').map(x => x.id)).toEqual(['m2'])
  })
  it('words come out of any shape', () => { expect(without({ a: ['Hi SAM RIVERS!', 3, null], 'Sam Rivers': { b: 'x sam@example.com.' } }, ['Sam Rivers', 'sam@example.com'])).toEqual({ a: ['Hi [removed]!', 3, null], '[removed]': { b: 'x [removed].' } }) })
})

describe('the copy and the door', () => {
  const post = async (body: unknown) => { const r = await POST(new Request('https://x.test', { method: 'POST', body: JSON.stringify(body) }), {} as never) as Response; return { status: r.status, j: await r.json() as Row } }
  it('has every row, no secrets, and raises the same watch as any export', async () => {
    rows('pos_customers')[0].loyalty_invite_token = 'secret'; const r = await post({ op: 'export', who })
    expect(r.status).toBe(200); expect(Object.keys(r.j.kept as Row)).toEqual(expect.arrayContaining(['pos_customers', 'pos_sales', 'bookings', 'sms_suppression', 'waitlist'])); expect(JSON.stringify(r.j)).not.toMatch(/secret|phone_enc|Mia/); expect(recordDataExport).toHaveBeenCalled()
  })
  it('owner only, with the sign-in again, and off unless switched on', async () => {
    h.owner = false; expect((await post({ op: 'find', text: 'rivers' })).status).toBe(403); h.owner = true
    h.stepped = false; expect((await post({ op: 'export', who })).status).toBe(428); expect((await post({ op: 'remove', who, word: 'REMOVE', seen: 'x' })).status).toBe(428)
    vi.stubEnv('ARIA_PERSON_REMOVAL', ''); expect((await post({ op: 'remove', who, word: 'REMOVE', seen: 'x' })).status).toBe(409); expect((await post({ op: 'look', who })).j.removal_on).toBe(false)
  })
})
