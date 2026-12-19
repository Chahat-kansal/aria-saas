import { describe, it, expect, vi, beforeEach } from 'vitest'
import { buildLedger, ledgerInputFile } from './ledger'
import {
  saveSandboxOutputs, signSandboxOutputUrl, sandboxOutputStoragePath, sandboxOutputAppPath,
  SANDBOX_OUTPUT_CONTENT_TYPES, type StorageBucketLike,
} from './storage'

// BRAIN-7 PHASE 3 — ledger injection + copy-out to the private bucket + owner-checked serving.

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const OTHER = '11111111-2222-4333-8444-555555555555'
const RUN = '9b2f7c1e-0d6a-4f4e-9a51-2c3d4e5f6a7b'

describe('buildLedger', () => {
  it('writes verified figures, sorted, with provenance', () => {
    const r = buildLedger(BID, [
      { key: 'rev_7d', value: 1234.5, unit: 'AUD', source: 'getRevenueSnapshot', asOf: '2026-12-20' },
      { key: 'covers_7d', value: null, source: 'pos_sales' },
    ], new Date('2026-12-20T00:00:00Z'))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(Object.keys(r.ledger.figures)).toEqual(['covers_7d', 'rev_7d'])
    expect(r.ledger.figures.rev_7d).toEqual({ value: 1234.5, unit: 'AUD', source: 'getRevenueSnapshot', asOf: '2026-12-20' })
    expect(r.ledger.figures.covers_7d.value).toBeNull()
    expect(ledgerInputFile(r.json)).toMatchObject({ name: 'ledger.json', mode: 0o444 })
  })
  it.each([
    [{ key: 'rev', value: NaN, source: 's' }, /finite/],
    [{ key: 'rev', value: Infinity, source: 's' }, /finite/],
    [{ key: 'rev', value: undefined as unknown as null, source: 's' }, /undefined/],
    [{ key: 'Rev 7d', value: 1, source: 's' }, /invalid ledger key/],
    [{ key: 'rev', value: 1, source: '' }, /no source/],
    [{ key: 'rev', value: { a: 1 } as unknown as null, source: 's' }, /unsupported/],
  ])('refuses %j', (entry, msg) => {
    const r = buildLedger(BID, [entry])
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(msg)
  })
  it('refuses duplicate keys and a non-uuid business', () => {
    expect(buildLedger(BID, [{ key: 'a', value: 1, source: 's' }, { key: 'a', value: 2, source: 's' }]).ok).toBe(false)
    expect(buildLedger('x', []).ok).toBe(false)
  })
})

function fakeStorage(opts: { uploadError?: string; signError?: string } = {}) {
  const uploads: { bucket: string; path: string; contentType: string; upsert: boolean }[] = []
  const signs: { bucket: string; path: string; ttl: number }[] = []
  const from = vi.fn((bucket: string): StorageBucketLike => ({
    upload: async (path, _b, o) => { uploads.push({ bucket, path, ...o }); return { error: opts.uploadError ? { message: opts.uploadError } : null } },
    createSignedUrl: async (path, ttl) => {
      signs.push({ bucket, path, ttl })
      return opts.signError ? { data: null, error: { message: opts.signError } } : { data: { signedUrl: 'https://signed/' + path }, error: null }
    },
  }))
  return { from, uploads, signs }
}

describe('saveSandboxOutputs', () => {
  let s: ReturnType<typeof fakeStorage>
  beforeEach(() => { s = fakeStorage() })

  it('uploads to the private reports bucket under the business prefix, never overwriting', async () => {
    const saved = await saveSandboxOutputs(BID, RUN, [{ name: 'page.pdf', bytes: Buffer.from('%PDF') }, { name: 'page.png', bytes: Buffer.from('x') }], { storage: s.from })
    expect(s.uploads).toEqual([
      { bucket: 'reports', path: `sandbox/${BID}/${RUN}/page.pdf`, contentType: 'application/pdf', upsert: false },
      { bucket: 'reports', path: `sandbox/${BID}/${RUN}/page.png`, contentType: 'image/png', upsert: false },
    ])
    expect(saved[0].appPath).toBe(`/api/aria/sandbox-output/${RUN}/page.pdf`)
  })
  it('refuses types the bucket does not allow (pptx/docx) instead of uploading', async () => {
    await expect(saveSandboxOutputs(BID, RUN, [{ name: 'deck.pptx', bytes: Buffer.from('x') }], { storage: s.from })).rejects.toThrow(/not allowed/)
    expect(s.uploads).toHaveLength(0)
  })
  it('an upload error throws (RULE 7) and names what was already saved', async () => {
    const bad = fakeStorage({ uploadError: 'mime type not allowed' })
    await expect(saveSandboxOutputs(BID, RUN, [{ name: 'a.pdf', bytes: Buffer.from('x') }], { storage: bad.from })).rejects.toThrow(/storage failed for a.pdf/)
  })
  it('content-type map matches the live bucket allow-list exactly', () => {
    const live = new Set(['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv', 'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/html'])
    expect(new Set(Object.values(SANDBOX_OUTPUT_CONTENT_TYPES))).toEqual(live)
  })
})

describe('signSandboxOutputUrl — the owner boundary', () => {
  it('signs only under the given (server-resolved) business prefix, 60 s TTL', async () => {
    const s = fakeStorage()
    const url = await signSandboxOutputUrl(BID, RUN, 'page.pdf', { storage: s.from })
    expect(url).toBe(`https://signed/sandbox/${BID}/${RUN}/page.pdf`)
    expect(s.signs[0]).toEqual({ bucket: 'reports', path: `sandbox/${BID}/${RUN}/page.pdf`, ttl: 60 })
  })
  it('another business never reaches this business’s object (different prefix)', () => {
    expect(sandboxOutputStoragePath(OTHER, RUN, 'page.pdf')).not.toContain(BID)
  })
  it('path traversal and unsupported names return null without touching storage', async () => {
    const s = fakeStorage()
    for (const n of ['../x.pdf', 'a/b.pdf', 'evil.sh', '.env']) expect(await signSandboxOutputUrl(BID, RUN, n, { storage: s.from })).toBeNull()
    expect(await signSandboxOutputUrl(BID, 'not-a-uuid', 'a.pdf', { storage: s.from })).toBeNull()
    expect(s.signs).toHaveLength(0)
  })
  it('missing object → null (404); other errors throw', async () => {
    expect(await signSandboxOutputUrl(BID, RUN, 'a.pdf', { storage: fakeStorage({ signError: 'Object not found' }).from })).toBeNull()
    await expect(signSandboxOutputUrl(BID, RUN, 'a.pdf', { storage: fakeStorage({ signError: 'boom' }).from })).rejects.toThrow(/boom/)
  })
  it('app path encodes', () => { expect(sandboxOutputAppPath(RUN, 'a.pdf')).toBe(`/api/aria/sandbox-output/${RUN}/a.pdf`) })
})
