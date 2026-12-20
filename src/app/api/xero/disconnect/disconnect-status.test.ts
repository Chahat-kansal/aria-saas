import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * REPAIR-6 P2 — two disconnect writers set pos_oauth_integrations.status = 'disconnected', which the
 * table's CHECK rejects, and discarded the error. The fake below enforces the CHECK exactly as dumped
 * live (21 Dec 2026), so a writer that uses a disallowed status gets the same 23514 Postgres returns.
 */
const ALLOWED = ['pending', 'authorising', 'connected', 'revoked', 'error', 'token_expired']

const h = vi.hoisted(() => ({
  writes: [] as Array<{ table: string; patch: Record<string, unknown> }>,
  failBiz: false,
}))

function chain(table: string) {
  let patch: Record<string, unknown> | null = null
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'limit']) self[m] = () => self
  self.update = (p: Record<string, unknown>) => { patch = p; return self }
  self.single = async () => ({ data: { id: 'biz-1' }, error: null })
  self.maybeSingle = self.single
  self.then = (f: (v: unknown) => unknown) => {
    let error: null | { message: string; code?: string } = null
    if (patch) {
      if (table === 'pos_oauth_integrations' && 'status' in patch && !ALLOWED.includes(String(patch.status))) {
        error = { code: '23514', message: 'new row for relation "pos_oauth_integrations" violates check constraint "pos_oauth_integrations_status_check"' }
      } else if (table === 'businesses' && h.failBiz) {
        error = { message: 'boom' }
      } else {
        h.writes.push({ table, patch })
      }
    }
    return Promise.resolve({ data: null, error }).then(f)
  }
  return self
}
const client = { auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) }, from: chain }
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: chain } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))

const xero = await import('./route')
const suppliers = await import('../../pos/suppliers/integrations/route')

beforeEach(() => { h.writes = []; h.failBiz = false })

describe('REPAIR-6 P2 — a disconnect writes a status the CHECK allows, and reads the error', () => {
  it('Xero disconnect marks the integration revoked and answers ok', async () => {
    const r = await xero.POST()
    expect(r.status).toBe(200)
    const w = h.writes.find(x => x.table === 'pos_oauth_integrations')
    expect(w?.patch.status).toBe('revoked')
  })

  it('Xero disconnect reports a failed write instead of ok (RULE 7)', async () => {
    h.failBiz = true
    const r = await xero.POST()
    expect(r.status).toBe(500)
  })

  it('supplier disconnect marks the integration revoked and answers ok', async () => {
    const req = new Request('http://x/api/pos/suppliers/integrations', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'disconnect', supplier_key: 'bidfood' }),
    })
    const r = await (suppliers.POST as unknown as (q: Request) => Promise<Response>)(req)
    expect(r.status).toBe(200)
    expect(h.writes.find(x => x.table === 'pos_oauth_integrations')?.patch.status).toBe('revoked')
  })

  it('no writer in either route names the rejected status', async () => {
    const { readFileSync } = await import('node:fs')
    for (const p of ['src/app/api/xero/disconnect/route.ts', 'src/app/api/pos/suppliers/integrations/route.ts']) {
      expect(readFileSync(p, 'utf8')).not.toMatch(/status:\s*'disconnected'/)
    }
  })
})
