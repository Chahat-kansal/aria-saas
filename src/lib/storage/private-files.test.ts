import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// FIX-SAFETY-1 PHASE 3 — owner documents go to the PRIVATE bucket behind an owner-checked route.

const storage: { uploads: Array<{ bucket: string; path: string; contentType: string }>; uploadError: { message: string } | null } = { uploads: [], uploadError: null }
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, _b: unknown, o: { contentType: string }) => { storage.uploads.push({ bucket, path, contentType: o.contentType }); return { error: storage.uploadError } },
        createSignedUrl: async (path: string, ttl: number) => ({ data: { signedUrl: `https://storage.example/${bucket}/${path}?ttl=${ttl}` }, error: null }),
      }),
    },
  },
}))

import {
  isPrivateMimeAllowed, safeFileName, privateFilePath, privateFileAppPath, parsePrivatePath, storePrivateFile,
  PRIVATE_FILES_BUCKET,
} from './private-files'

const BIZ = 'ff5055a0-c351-4ada-817a-1804961035f3'
const USER = '11111111-2222-4333-8444-555555555555'

beforeEach(() => { storage.uploads = []; storage.uploadError = null })

describe('paths', () => {
  it('encodes who may read in the path and round-trips through the app route', () => {
    const p = privateFilePath('compliance', { kind: 'business', id: BIZ }, 'Food licence 2026.pdf')
    expect(p).toBe(`compliance/b/${BIZ}/Food licence 2026.pdf`)
    const app = privateFileAppPath(p)
    expect(app).toBe(`/api/files/private/compliance/b/${BIZ}/Food%20licence%202026.pdf`)
    const segs = app.replace('/api/files/private/', '').split('/')
    expect(parsePrivatePath(segs)).toEqual({ storagePath: p, scope: { kind: 'business', id: BIZ } })
  })
  it('rejects traversal, unknown areas, non-uuid scopes and extra segments', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd')
    expect(parsePrivatePath(['compliance', 'b', BIZ, '..'])).toBeNull()
    expect(parsePrivatePath(['invoices', 'b', BIZ, 'x.pdf'])).toBeNull()
    expect(parsePrivatePath(['compliance', 'b', 'not-a-uuid', 'x.pdf'])).toBeNull()
    expect(parsePrivatePath(['compliance', 'x', BIZ, 'x.pdf'])).toBeNull()
    expect(parsePrivatePath(['compliance', 'b', BIZ, 'a', 'x.pdf'])).toBeNull()
    expect(() => privateFilePath('compliance', { kind: 'user', id: 'nope' }, 'x.pdf')).toThrow()
  })
})

describe('MIME — mirrors the private bucket, read live', () => {
  it('allows what the bucket allows and nothing else', () => {
    for (const t of ['application/pdf', 'image/png', 'image/jpeg', 'image/webp']) expect(isPrivateMimeAllowed(t)).toBe(true)
    for (const t of ['application/msword', 'image/heic', '', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']) expect(isPrivateMimeAllowed(t)).toBe(false)
  })
})

describe('storePrivateFile', () => {
  it('uploads to the PRIVATE bucket and returns the owner-checked app path, never a storage URL', async () => {
    const r = await storePrivateFile({ area: 'weekly-reports', scope: { kind: 'business', id: BIZ }, fileName: 'weekly-2026-12-14.pdf', body: Buffer.from('%PDF'), contentType: 'application/pdf' })
    expect(r).toEqual({ ok: true, storagePath: `weekly-reports/b/${BIZ}/weekly-2026-12-14.pdf`, appPath: `/api/files/private/weekly-reports/b/${BIZ}/weekly-2026-12-14.pdf` })
    expect(storage.uploads).toEqual([{ bucket: PRIVATE_FILES_BUCKET, path: `weekly-reports/b/${BIZ}/weekly-2026-12-14.pdf`, contentType: 'application/pdf' }])
    expect(PRIVATE_FILES_BUCKET).toBe('reports')
  })
  it('a type the bucket refuses is reported, not uploaded', async () => {
    const r = await storePrivateFile({ area: 'visa-docs', scope: { kind: 'user', id: USER }, fileName: 'x.docx', body: Buffer.from(''), contentType: 'application/msword' })
    expect(r).toMatchObject({ ok: false, reason: 'mime_not_allowed' })
    expect(storage.uploads).toHaveLength(0)
  })
  it('a failed upload is an error, never a link', async () => {
    storage.uploadError = { message: 'boom' }
    const r = await storePrivateFile({ area: 'compliance', scope: { kind: 'business', id: BIZ }, fileName: 'x.pdf', body: Buffer.from(''), contentType: 'application/pdf' })
    expect(r).toEqual({ ok: false, reason: 'upload_failed', message: 'boom' })
  })
})

describe('source rails — the four owner-document uploads no longer write a public blob by default', () => {
  const ROOT = join(__dirname, '..', '..', '..')
  const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8')
  it.each(['src/app/api/reports/weekly-generate/route.ts', 'src/lib/reports/weekly-cron.ts'])('%s has no public upload at all', rel => {
    expect(read(rel)).not.toMatch(/access:\s*'public'/)
    expect(read(rel)).toMatch(/storePrivateFile\(/)
  })
  it.each(['src/app/api/compliance/upload/route.ts', 'src/app/api/visa/upload/route.ts'])('%s stores privately first; public only for a type the bucket refuses', rel => {
    const src = read(rel)
    const priv = src.indexOf('storePrivateFile(')
    const pub = src.indexOf("access: 'public'")
    expect(priv).toBeGreaterThan(-1)
    expect(pub).toBeGreaterThan(priv)
    expect(src.slice(priv, pub)).toMatch(/mime_not_allowed|reason === 'upload_failed'/)
  })
})
