import { beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * An invoice goes to Xero once. It used to write its Xero id to a column that does not exist, so nothing was kept and a second press
 * made a second invoice. MUTATIONS (each red): no look before sending · the send not recorded · a failed look treated as "not sent".
 */
const h = vi.hoisted(() => ({ log: [] as Array<Record<string, unknown>>, lookFails: false, logFails: false, puts: 0 }))
const ID = '00000000-0000-4000-8000-000000000001'
const db = { auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) }, from: (t: string) => {
  const f: Record<string, unknown> = {}, q: Record<string, unknown> = {}
  const rows = () => (t === 'invoices' ? [{ id: ID, business_id: 'b1', invoice_number: '1', status: 'sent' }] : t === 'businesses' ? [{ id: 'b1', xero_refresh_token: 'r', xero_connected_at: 'x', xero_tenant_id: 't' }] : t === 'audit_logs' ? h.log.filter(r => Object.entries(f).every(([k, v]) => r[k] === v)) : [])
  const done = async () => (t === 'audit_logs' && h.lookFails ? { data: null, error: { message: 'timeout' } } : { data: rows(), error: null })
  Object.assign(q, { select: () => q, eq: (k: string, v: unknown) => { f[k] = v; return q }, order: () => q, limit: () => q, update: () => q,
    maybeSingle: async () => ({ data: rows()[0], error: null }), single: async () => ({ data: rows()[0], error: null }),
    insert: async (r: Record<string, unknown>) => { if (h.logFails) return { error: { message: 'no' } }; h.log.push({ ...r, created_at: '2026-12-26T00:00:00Z' }); return { error: null } },
    then: (ok: (v: unknown) => unknown) => done().then(ok) })
  return q
} }
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => db }))
vi.mock('@/lib/supabase-admin', () => ({ get supabaseAdmin() { return db } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
import { POST } from './route'
const send = async () => { const r = await (POST as unknown as (q: Request, c: unknown) => Promise<Response>)(new Request('http://t/x', { method: 'POST' }), { params: { id: ID } }); return { status: r.status, json: await r.json() } }
beforeEach(() => {
  Object.assign(h, { log: [], lookFails: false, logFails: false, puts: 0 }); vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('XERO_CLIENT_ID', 'made-up'); vi.stubEnv('XERO_CLIENT_SECRET', 'made-up')
  vi.stubGlobal('fetch', async (u: string) => { if (u.includes('Invoices')) { h.puts++; return Response.json({ Invoices: [{ InvoiceID: 'xero-1' }] }) } return Response.json({ access_token: 'a', refresh_token: 'r2' }) })
})
describe('an invoice goes to Xero once', () => {
  it('the first press sends and keeps Xero’s id; the second is refused in words and sends nothing', async () => {
    expect(await send()).toEqual({ status: 200, json: { ok: true, xero_invoice_id: 'xero-1' } })
    expect(h.log).toMatchObject([{ action: 'invoice.sent_to_xero', resource_id: ID, metadata: { xero_invoice_id: 'xero-1' } }])
    expect(await send()).toEqual({ status: 409, json: { error: 'This invoice went to Xero on 26/12/2026. Change it there.' } })
    expect(h.puts).toBe(1)
  })
  it('nothing is sent when Aria cannot tell whether it already went', async () => { h.lookFails = true; expect((await send()).status).toBe(503); expect(h.puts).toBe(0) })
  it('sent but not recorded says so', async () => { h.logFails = true; expect((await send()).json.warning).toMatch(/Do not send it again/) })
})
