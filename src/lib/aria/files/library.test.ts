import { describe, it, expect, vi, beforeEach } from 'vitest'
import { has, writeOf, type Call, type Result } from '@/lib/aria/test-fakes/recording-supabase'

/**
 * PARITY-FEAT-1 P3 — the file library.
 * MUTATION CHECKS (RUN-PARITY-FEAT-1.md): drop `.eq('business_id', bid)` from ownedFile → "another
 * business's file is not found" goes red; drop the confirm=1 check → "removal needs confirm" goes red;
 * make DELETE a real delete → "removal is soft" goes red; drop `.is('purge_after', null)` from the
 * list → "private chat files are not listed" goes red.
 */
const h = vi.hoisted(() => ({ resolver: (() => ({ data: null, error: null })) as (c: Call) => Result }))
const fake = await vi.hoisted(async () => {
  const { makeRecordingSupabase } = await import('@/lib/aria/test-fakes/recording-supabase')
  return makeRecordingSupabase(c => h.resolver(c))
})
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fake.client, userId: 'u1', businessId: 'b1' }),
}))
import { safeFileName, storagePathFor, sha256Hex, displayName, saveAttachment, servable, linkFilesToThread } from './library'

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const FID = '0b6f8d3e-1c2a-4b5c-9d8e-7f6a5b4c3d2e'
const file = (body = 'hello invoice', name = 'Bidfood invoice #12.pdf', type = 'application/pdf') =>
  ({ name, type, arrayBuffer: async () => new TextEncoder().encode(body).buffer as ArrayBuffer })
beforeEach(() => { fake.calls.length = 0; h.resolver = () => ({ data: null, error: null }) })
type H = (r: Request, c?: unknown) => Promise<Response>

describe('pure helpers', () => {
  it('paths start with the business id (the table CHECK) and carry a safe name', () => {
    const p = storagePathFor(BID, 'Bidfood invoice #12 (Dec).pdf', 'r1')
    expect(p).toBe(BID + '/r1/Bidfood-invoice-12-Dec.pdf')
    expect(p.split('/')[0]).toBe(BID)
    expect(safeFileName('../../etc/passwd')).not.toContain('/')
    expect(safeFileName('')).toBe('file')
  })
  it('fingerprint is hex64; display name is 1..255', () => {
    expect(sha256Hex(Buffer.from('a'))).toMatch(/^[0-9a-f]{64}$/)
    expect(displayName('')).toBe('file')
    expect(displayName('x'.repeat(300))).toHaveLength(255)
  })
  it('servable: ready, not removed, not past a private chat purge', () => {
    expect(servable({ status: 'ready', deleted_at: null, purge_after: null })).toBe(true)
    expect(servable({ status: 'deleted', deleted_at: 'x' })).toBe(false)
    expect(servable({ status: 'ready', purge_after: '2000-01-01T00:00:00Z' })).toBe(false)
    expect(servable(null)).toBe(false)
  })
})

describe('saveAttachment', () => {
  it('a new file: uploaded to the private bucket, row written with fingerprint and owner', async () => {
    h.resolver = c => c.table === 'aria_tenant_files' && c.ops.some(o => o.name === 'insert') ? { data: { id: 'f1' }, error: null } : { data: null, error: null }
    const id = await saveAttachment(BID, file(), { userId: 'u1', conversationId: 'c1', purgeAfter: null })
    expect(id).toBe('f1')
    const up = fake.calls.find(c => c.table === 'storage:aria-files')!
    expect(up.ops[0]!.name).toBe('upload')
    expect(String(up.ops[0]!.args[0])).toMatch(new RegExp('^' + BID + '/'))
    const row = writeOf(fake.calls.find(c => c.table === 'aria_tenant_files' && c.ops.some(o => o.name === 'insert'))!)!.args[0] as Record<string, unknown>
    expect(row).toMatchObject({ business_id: BID, uploaded_by: 'u1', conversation_id: 'c1', storage_bucket: 'aria-files', mime_type: 'application/pdf', status: 'ready', purge_after: null, original_name: 'Bidfood invoice #12.pdf' })
    expect(String(row.sha256)).toMatch(/^[0-9a-f]{64}$/)
  })
  it('the same file again (re-attached) is not stored twice', async () => {
    h.resolver = c => c.table === 'aria_tenant_files' && has(c, 'eq', 'sha256', sha256Hex(Buffer.from('hello invoice'))) ? { data: { id: 'f-old' }, error: null } : { data: null, error: null }
    expect(await saveAttachment(BID, file(), { userId: 'u1', conversationId: null, purgeAfter: null })).toBe('f-old')
    expect(fake.calls.some(c => c.table === 'storage:aria-files')).toBe(false)
  })
  it('a private chat file is always its own row, with the chat’s purge date', async () => {
    h.resolver = c => c.table === 'aria_tenant_files' && c.ops.some(o => o.name === 'insert') ? { data: { id: 'fp' }, error: null } : { data: { id: 'would-dedupe' }, error: null }
    expect(await saveAttachment(BID, file(), { userId: 'u1', conversationId: 'c1', purgeAfter: '2027-01-19T00:00:00.000Z' })).toBe('fp')
    const row = writeOf(fake.calls.find(c => c.ops.some(o => o.name === 'insert'))!)!.args[0] as Record<string, unknown>
    expect(row.purge_after).toBe('2027-01-19T00:00:00.000Z')
  })
  it('an upload failure saves nothing and says so; a row failure removes the orphan upload', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    h.resolver = c => c.table === 'storage:aria-files' ? { data: null, error: { message: 'bucket down' } } : { data: null, error: null }
    expect(await saveAttachment(BID, file(), { userId: 'u1', conversationId: null, purgeAfter: null })).toBeNull()
    fake.calls.length = 0
    h.resolver = c => c.table === 'aria_tenant_files' && c.ops.some(o => o.name === 'insert') ? { data: null, error: { message: '23514' } } : { data: null, error: null }
    expect(await saveAttachment(BID, file(), { userId: 'u1', conversationId: null, purgeAfter: null })).toBeNull()
    expect(fake.calls.filter(c => c.table === 'storage:aria-files').map(c => c.ops[0]!.name)).toEqual(['upload', 'remove'])
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
  it('an empty file is not saved', async () => {
    expect(await saveAttachment(BID, file(''), { userId: 'u1', conversationId: null, purgeAfter: null })).toBeNull()
  })
  it('linking only claims this business’s unlinked rows', async () => {
    await linkFilesToThread('b1', ['f1'], 'c9')
    const c = fake.calls[0]!
    expect(has(c, 'eq', 'business_id', 'b1') && has(c, 'is', 'conversation_id', null)).toBe(true)
  })
})

describe('/api/aria/files', () => {
  it('lists this business’s ready files; private chat files are not listed', async () => {
    h.resolver = () => ({ data: [{ id: 'f1' }], error: null })
    const { GET } = await import('@/app/api/aria/files/route')
    const j = await (await (GET as unknown as H)(new Request('http://x/api/aria/files'))).json()
    expect(j.files).toHaveLength(1)
    const c = fake.calls[0]!
    expect(has(c, 'eq', 'business_id', 'b1') && has(c, 'is', 'purge_after', null) && has(c, 'is', 'deleted_at', null) && has(c, 'eq', 'status', 'ready')).toBe(true)
  })
  it('a signed URL is 60 seconds and only for an owned, servable file', async () => {
    h.resolver = c => c.table === 'storage:aria-files' ? { data: { signedUrl: 'https://signed' }, error: null }
      : { data: { id: FID, storage_path: 'b1/r/x.pdf', original_name: 'x.pdf', mime_type: 'application/pdf', size_bytes: 3, status: 'ready', deleted_at: null, purge_after: null }, error: null }
    const { GET } = await import('@/app/api/aria/files/[id]/route')
    const res = await (GET as unknown as H)(new Request('http://x?download=1'), { params: { id: FID } })
    expect(await res.json()).toMatchObject({ url: 'https://signed', expires_in: 60 })
    const sign = fake.calls.find(c => c.table === 'storage:aria-files')!.ops[0]!
    expect(sign.name).toBe('createSignedUrl')
    expect(sign.args.slice(0, 3)).toEqual(['b1/r/x.pdf', 60, { download: 'x.pdf' }])
    expect(has(fake.calls[0]!, 'eq', 'business_id', 'b1')).toBe(true)
  })
  it('another business’s file is not found, and nothing is signed', async () => {
    h.resolver = () => ({ data: null, error: null })
    const { GET } = await import('@/app/api/aria/files/[id]/route')
    expect((await (GET as unknown as H)(new Request('http://x'), { params: { id: FID } })).status).toBe(404)
    expect(fake.calls.some(c => c.table === 'storage:aria-files')).toBe(false)
  })
  it('removal needs confirm=1, and is soft (status deleted + deleted_at), business-scoped', async () => {
    const { DELETE } = await import('@/app/api/aria/files/[id]/route')
    expect((await (DELETE as unknown as H)(new Request('http://x', { method: 'DELETE' }), { params: { id: FID } })).status).toBe(400)
    expect(fake.calls).toHaveLength(0)
    h.resolver = () => ({ data: { id: FID }, error: null })
    const res = await (DELETE as unknown as H)(new Request('http://x?confirm=1', { method: 'DELETE' }), { params: { id: FID } })
    expect(res.status).toBe(200)
    const w = writeOf(fake.calls[0]!)!
    expect(w.name).toBe('update')
    expect(w.args[0]).toMatchObject({ status: 'deleted' })
    expect(has(fake.calls[0]!, 'eq', 'business_id', 'b1')).toBe(true)
    expect(fake.calls.some(c => c.table === 'storage:aria-files')).toBe(false)
  })
})

describe('the nightly purge removes expired private-chat files', () => {
  it('removes the bytes, then marks the rows deleted', async () => {
    process.env.CRON_SECRET = 's3'
    h.resolver = c => {
      if (c.table === 'rpc:aria_purge_expired_incognito') return { data: 0, error: null }
      if (c.table === 'aria_tenant_files' && c.ops.some(o => o.name === 'lt')) return { data: [{ id: 'f1', storage_path: 'b/r/x.pdf' }], error: null }
      return { data: null, error: null }
    }
    const { GET } = await import('@/app/api/cron/purge-incognito/route')
    const j = await (await GET(new Request('http://x', { headers: { authorization: 'Bearer s3' } }))).json()
    expect(j).toEqual({ ok: true, purged: 0, files_removed: 1 })
    expect(fake.calls.find(c => c.table === 'storage:aria-files')!.ops[0]).toEqual({ name: 'remove', args: [['b/r/x.pdf']] })
    expect(writeOf(fake.calls.filter(c => c.table === 'aria_tenant_files').pop()!)!.args[0]).toMatchObject({ status: 'deleted' })
  })
})
