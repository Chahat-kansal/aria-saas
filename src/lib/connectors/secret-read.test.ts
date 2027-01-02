/** M88 — reading a secret leaves a line that says so, and never the secret. */
import { beforeEach, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, answer: { data: null as unknown, error: null as { message: string } | null }, logDown: false }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc: async () => h.answer, from: (t: string) => ({ insert: async (r: Record<string, unknown>) => { if (h.logDown) return { error: { message: 'no' } }; h.rows.push({ t, ...r }); return { error: null } } }) } }))
import { getSecret } from './vault'
const B = '11111111-1111-4111-8111-111111111111', SECRET = 'sk-very-secret-value-123'
beforeEach(() => { h.rows = []; h.logDown = false; h.answer = { data: SECRET, error: null }; vi.spyOn(console, 'error').mockImplementation(() => {}) })
it('one line for each read: found, none, failed', async () => {
  expect(await getSecret(B, 'xero', 'access')).toBe(SECRET)
  h.answer = { data: null, error: null }; expect(await getSecret(B, 'xero', 'refresh')).toBeNull()
  h.answer = { data: null, error: { message: 'x' } }; await expect(getSecret(B, 'xero', 'extra')).rejects.toThrow()
  expect(h.rows.map(r => [r.t, r.action, r.business_id, r.resource_id, r.metadata])).toEqual((['yes', 'none', 'failed'] as const).map((found, i) => ['audit_logs', 'secret.read', B, null, { connection: 'xero', kind: ['access', 'refresh', 'extra'][i], found }]))
  expect(JSON.stringify(h.rows)).not.toMatch(/very-secret|sk-/)
})
it('the log being down does not stop the read', async () => { h.logDown = true; expect(await getSecret(B, 'xero', 'access')).toBe(SECRET) })
