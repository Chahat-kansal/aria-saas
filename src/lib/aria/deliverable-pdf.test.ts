import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// OUTPUT-URGENT-1 ITEM 1 — deliverable PDFs must never be written to a public location again.

type Row = { id: string; business_id: string; pdf_url: string | null; render_html: string | null; title: string; status: string }
const state: {
  rows: Row[]
  uploads: Array<{ bucket: string; path: string; opts: unknown }>
  signed: Array<{ bucket: string; path: string; ttl: number }>
} = { rows: [], uploads: [], signed: [] }

function query(table: string) {
  const filters: Record<string, unknown> = {}
  let patch: Record<string, unknown> | null = null
  const q = {
    select: () => q,
    eq: (col: string, val: unknown) => { filters[col] = val; return q },
    update: (p: Record<string, unknown>) => { patch = p; return q },
    maybeSingle: async () => {
      const r = state.rows.find(x => Object.entries(filters).every(([k, v]) => (x as unknown as Record<string, unknown>)[k] === v))
      return { data: r ?? null, error: null }
    },
    then: (resolve: (v: unknown) => void) => {
      if (table === 'aria_task_outputs' && patch) {
        for (const r of state.rows) {
          if (Object.entries(filters).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v)) Object.assign(r, patch)
        }
      }
      resolve({ error: null })
    },
  }
  return q
}

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (t: string) => query(t),
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, _b: unknown, opts: unknown) => { state.uploads.push({ bucket, path, opts }); return { error: null } },
        createSignedUrl: async (path: string, ttl: number) => { state.signed.push({ bucket, path, ttl }); return { data: { signedUrl: 'https://x.supabase.co/storage/v1/object/sign/' + bucket + '/' + path + '?token=t' }, error: null } },
        download: async () => ({ data: new Blob([new Uint8Array([37, 80, 68, 70])]), error: null }),
      }),
    },
  },
}))
vi.mock('@sparticuz/chromium', () => ({ default: { args: [], executablePath: async () => '/bin/chromium' } }))
vi.mock('puppeteer-core', () => ({
  default: {
    launch: async () => ({
      newPage: async () => ({ setContent: async () => undefined, pdf: async () => new Uint8Array([37, 80, 68, 70]) }),
      close: async () => undefined,
    }),
  },
}))

import {
  exportDeliverablePdf, signDeliverablePdfUrl, readDeliverablePdf,
  deliverablePdfAppPath, deliverablePdfStoragePath, DELIVERABLE_PDF_BUCKET, isLegacyPublicPdfUrl,
} from './deliverable-pdf'

const BIZ = 'ff5055a0-c351-4ada-817a-1804961035f3'
const OTHER = '00000000-0000-0000-0000-000000000000'

beforeEach(() => {
  state.rows = [
    { id: 'out-new', business_id: BIZ, pdf_url: null, render_html: '<p>x</p>', title: 'T', status: 'ready' },
    { id: 'out-legacy', business_id: BIZ, pdf_url: 'https://abc.public.blob.vercel-storage.com/deliverables/out-legacy.pdf', render_html: '<p>x</p>', title: 'L', status: 'ready' },
    { id: 'out-failed', business_id: BIZ, pdf_url: null, render_html: null, title: 'Request Outside System Scope', status: 'failed' },
  ]
  state.uploads = []
  state.signed = []
})

describe('deliverable PDF privacy (OUTPUT-URGENT-1 item 1)', () => {
  it('uploads a new PDF to the private reports bucket, scoped by business, and stores an app path', async () => {
    const url = await exportDeliverablePdf('out-new', BIZ)
    expect(url).toBe(deliverablePdfAppPath('out-new'))
    expect(url.startsWith('/api/aria/deliverable-pdf/')).toBe(true)
    expect(isLegacyPublicPdfUrl(url)).toBe(false)
    expect(state.uploads).toHaveLength(1)
    expect(state.uploads[0].bucket).toBe(DELIVERABLE_PDF_BUCKET)
    expect(state.uploads[0].path).toBe(deliverablePdfStoragePath(BIZ, 'out-new'))
    expect(state.rows[0].pdf_url).toBe(url)
  })

  it('never imports the public Vercel Blob uploader', () => {
    const src = readFileSync(join(__dirname, 'deliverable-pdf.ts'), 'utf8')
    expect(src).not.toMatch(/from '@vercel\/blob'/)
    expect(src).not.toMatch(/access:\s*'public'/)
  })

  it('signs a short-lived link only for a row of the given business', async () => {
    await exportDeliverablePdf('out-new', BIZ)
    const signed = await signDeliverablePdfUrl('out-new', BIZ)
    expect(signed).toContain('/sign/reports/deliverables/' + BIZ + '/out-new.pdf')
    expect(state.signed[0].ttl).toBeLessThanOrEqual(300)
    expect(await signDeliverablePdfUrl('out-new', OTHER)).toBeNull()
  })

  it('leaves legacy public rows exactly as they were (old links keep working, nothing moved)', async () => {
    const before = state.rows[1].pdf_url
    expect(await exportDeliverablePdf('out-legacy', BIZ)).toBe(before)
    expect(await signDeliverablePdfUrl('out-legacy', BIZ)).toBe(before)
    expect(state.uploads).toHaveLength(0)
  })

  // OUTPUT-URGENT-1 ITEM 3 — a failed deliverable is never printed as a finished document.
  it('refuses to export a failed deliverable', async () => {
    await expect(exportDeliverablePdf('out-failed', BIZ)).rejects.toThrow(/could not be produced/)
    expect(state.uploads).toHaveLength(0)
  })

  it('reads bytes server-side for email attachments', async () => {
    const buf = await readDeliverablePdf('out-new', BIZ)
    expect(buf.subarray(0, 4).toString()).toBe('%PDF')
  })
})
