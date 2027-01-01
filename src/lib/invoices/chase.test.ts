import { beforeEach, describe, expect, it, vi } from 'vitest'
type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ t: {} as Record<string, Array<Record<string, unknown>>>, docs: {} as Record<string, unknown>, sms: [] as Array<[string, string]>, ok: true, before: null as null | (() => void) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  let rows = [...(h.t[t] ?? [])], one = false; const q: Record<string, unknown> = {}
  Object.assign(q, { select: () => q, order: () => q, limit: () => q, range: () => q, eq: (k: string, v: unknown) => { if (!k.includes('->')) rows = rows.filter(r => r[k] === v); return q }, in: (k: string, v: unknown[]) => { rows = rows.filter(r => v.includes(r[k])); return q }, maybeSingle: () => { one = true; return q },
    then: (ok: (x: unknown) => unknown) => { if (one && t === 'invoices') h.before?.(); return Promise.resolve({ data: one ? rows[0] ?? null : rows, error: null }).then(ok) } })
  return q
} } }))
vi.mock('@/lib/inbox/store', () => ({ loadDoc: async (b: string, t: string) => ({ config: h.docs[b + t] ?? null, updatedAt: null }), mutateDoc: async (b: string, t: string, n: (r: unknown) => unknown, f: (d: unknown) => { doc: unknown; result?: unknown }) => { const r = f(n(h.docs[b + t] ?? null)); h.docs[b + t] = JSON.parse(JSON.stringify(r.doc)); return r } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/clicksend', () => ({ normalisePhone: (p: string | null) => p, sendSMS: async (to: string, m: string) => { h.sms.push([to, m]); return { ok: h.ok } } }))
import { canSendNow, DEFAULT_DAYS, DEFAULT_TEXTS, fingerprint, textProblem } from './chase'
import { chaseBusiness, chaseView, stopCustomer, turnOff, turnOn } from './chase-store'

const B = 'biz', NOON = new Date('2026-12-16T01:00:00Z') // Wednesday noon in Melbourne
const inv = (id: string, due: string, o: Row = {}): Row => ({ id, business_id: B, invoice_number: 'INV-' + id, status: 'overdue', bill_to_name: 'Ana Lee', bill_to_email: 'ana@x.com', customer_id: 'c1', total: 110, due_date: due, sent_at: '2026-12-01T00:00:00Z', signature_token: 'tok', auto_reminders: true, ...o })
const on = () => turnOn(B, DEFAULT_DAYS, DEFAULT_TEXTS, fingerprint(DEFAULT_DAYS, DEFAULT_TEXTS)), later = (d: number) => new Date(NOON.getTime() + d * 86_400_000)
beforeEach(() => { Object.assign(h, { docs: {}, sms: [], ok: true, before: null, t: { invoices: [inv('1', '2026-12-13')], customers: [{ id: 'c1', business_id: B, phone: '+61400000001' }], businesses: [{ id: B, name: 'Sip', business_state: 'VIC' }], sms_suppression: [] } }) })

describe('invoice chase', () => {
  it('is off, and cannot be turned on without the texts having been shown', async () => {
    expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 0 }); expect(await turnOn(B, DEFAULT_DAYS, DEFAULT_TEXTS, 'no')).toContain('Read each text'); expect((await chaseView(B, undefined, NOON)).on).toBe(false)
    const v = await chaseView(B, undefined, NOON); expect(v.preview).toMatchObject({ real: true, to: 'Ana Lee' }); expect(v.preview.texts[0]).toContain('Hi Ana, invoice INV-1 from Sip for $110.00 was due on 13/12/2026'); expect(await turnOn(B, v.days, v.texts, v.print)).toBeNull()
  })
  it('sends each text once, on its day, and stops when it is paid', async () => {
    await on(); expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 1 }); expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 0 }); expect(h.sms[0][0]).toBe('+61400000001'); expect(h.sms[0][1]).toContain('/invoice/1?t=tok')
    expect(await chaseBusiness(B, later(6))).toMatchObject({ sent: 0 }); expect(await chaseBusiness(B, later(7))).toMatchObject({ sent: 1 })
    h.t.invoices[0].status = 'paid'; expect(await chaseBusiness(B, later(20))).toMatchObject({ sent: 0 })
  })
  it('paid while the list was being read: nothing goes', async () => { await on(); h.before = () => { h.t.invoices[0].status = 'paid' }; expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 0 }); expect(h.sms).toEqual([]) })
  it('an old invoice gets one text and then the usual gaps, never three at once', async () => { h.t.invoices = [inv('1', '2026-10-01')]; await on(); expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 1 }); expect(await chaseBusiness(B, later(1))).toMatchObject({ sent: 0 }); expect(await chaseBusiness(B, later(7))).toMatchObject({ sent: 1 }) })
  it('one text a customer, however many invoices; the next at least three days on', async () => { h.t.invoices.push(inv('2', '2026-12-12')); await on(); expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 1 }); expect(await chaseBusiness(B, later(2))).toMatchObject({ sent: 0 }); expect(await chaseBusiness(B, later(5))).toMatchObject({ sent: 1 }) })
  it('stops for one customer, for a customer who says they have paid, and for everybody', async () => {
    await on(); await stopCustomer(B, 'c1', true); expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 0 }); await stopCustomer(B, 'c1', false)
    h.t.invoices[0].status = 'pending_payment_confirm'; expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 0 }); h.t.invoices[0].status = 'overdue'; await turnOff(B); expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 0 })
  })
  it('quiet at night, on Sunday and on a public holiday', async () => {
    await on(); expect([8, 9, 17, 18].map(x => canSendNow(x, 3, false))).toEqual([false, true, true, false])
    for (const t of ['2026-12-16T09:00:00Z', '2026-12-20T01:00:00Z', '2026-12-25T01:00:00Z']) expect((await chaseBusiness(B, new Date(t))).quiet).toBe(true)
    expect(h.sms).toEqual([])
  })
  it('texted STOP: no text goes to that number', async () => { h.t.sms_suppression = [{ id: 's', business_id: B, phone: '+61400000001' }]; h.t.invoices[0].bill_to_email = null; await on(); expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 0, failed: 0 }); expect((await chaseView(B, undefined, NOON)).next[0].by).toBeNull() })
  it('a text that failed is tried again another day, not the same day', async () => { await on(); h.ok = false; expect(await chaseBusiness(B, NOON)).toMatchObject({ failed: 1 }); h.ok = true; expect(await chaseBusiness(B, NOON)).toMatchObject({ sent: 0 }); expect(await chaseBusiness(B, later(3))).toMatchObject({ sent: 1 }) })
  it('refuses threats, and texts that do not say what is owed', () => {
    expect(textProblem(DEFAULT_DAYS, DEFAULT_TEXTS)).toBeNull()
    for (const t of ['FINAL NOTICE {invoice} {amount}', 'Pay {invoice} {amount} or we take legal action', '{invoice} {amount} your credit rating', '{invoice} {amount} this will be escalated']) expect(textProblem([3], [t]), t).toContain('threaten')
    expect(textProblem([3], ['Pay me'])).toContain('{invoice}'); expect(textProblem([3, 4], ['{invoice} {amount}', '{invoice} {amount}'])).toContain('3 days'); expect(textProblem([3], ['{invoice} {amount} {phone}'])).toContain('{phone}')
  })
})
