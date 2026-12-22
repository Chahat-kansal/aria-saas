import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { schemaDb } from '@/lib/testing/schema-db'

// Read live from storage.buckets on 23 Dec 2026.
const ARIA_EXPORTS_ALLOWS = ['text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/pdf', 'application/octet-stream']
const h = vi.hoisted(() => ({ out: null as Record<string, unknown> | null }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => { const q: Record<string, unknown> = {}; for (const m of ['select', 'eq']) q[m] = () => q; q.maybeSingle = async () => ({ data: h.out, error: null }); return q } } }))
import { runExport } from './data-export'
import { exportDeliverablePdf } from '../deliverable-pdf'

describe('B1 — "Download everything" uploads a file the bucket takes', () => {
  it('ends ready, with a zip in the bucket', async () => {
    const db = schemaDb({ aria_data_exports: [{ id: 'e1', business_id: 'A', status: 'queued' }], businesses: [{ id: 'A', name: 'Sip', user_id: 'u', slug: 'sip' }] })
    const stored: Array<{ path: string; bytes: Buffer }> = []
    db.storage = { from: () => ({ upload: async (p: string, b: Buffer, o: { contentType: string }) => {
      if (!ARIA_EXPORTS_ALLOWS.includes(o.contentType)) return { error: { message: `mime type ${o.contentType} is not supported` } }
      stored.push({ path: p, bytes: b }); return { error: null }
    } }) }
    expect(await runExport('e1', db as never)).toBe('ready')
    expect(stored[0].path).toMatch(/\.zip$/)
    expect(stored[0].bytes.subarray(0, 2).toString()).toBe('PK')
    expect(db.tables.aria_data_exports[0]).toMatchObject({ status: 'ready', storage_path: stored[0].path })
  })
})

describe('B14 — a document marked "partly done" can be downloaded', () => {
  it('partial with a PDF returns it; a failed one is still refused', async () => {
    h.out = { id: 'o', status: 'partial', pdf_url: '/api/aria/deliverable-pdf/o' }
    expect(await exportDeliverablePdf('o', 'A')).toBe('/api/aria/deliverable-pdf/o')
    h.out = { id: 'o', status: 'failed', pdf_url: null }
    await expect(exportDeliverablePdf('o', 'A')).rejects.toThrow(/could not be produced/)
  })
})

describe('B9 — every route that prints a PDF itself ships with the browser', () => {
  const cfg = fs.readFileSync('next.config.mjs', 'utf8')
  const keys = [...cfg.matchAll(/'(\/api\/[^']+)': \['\.\/node_modules\/@sparticuz\/chromium\/bin/g)].map(m => m[1])
  const routes = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => (d.isDirectory() ? routes(path.join(dir, d.name)) : d.name === 'route.ts' ? [path.join(dir, d.name)] : []))
  const covered = (url: string) => keys.some(k => url.startsWith(k))
  // What launches the browser, directly or one import away.
  const PRINTERS = /@sparticuz\/chromium|@\/lib\/(reports\/(weekly-pdf|send-scheduled-reports)|inventory\/report-pdf|menu\/menu-pdf|aria\/canopy-reports)'/

  it('each printing route, and the cron dispatchers that run one, is listed', () => {
    const printing = routes('src/app/api').filter(f => PRINTERS.test(fs.readFileSync(f, 'utf8'))).map(f => '/' + path.dirname(f).split(path.sep).slice(2).join('/'))
    expect(printing.length).toBeGreaterThan(7)
    expect(printing.filter(u => !covered(u))).toEqual([])
    const dispatch = routes('src/app/api/cron/dispatch').filter(f => /cron\/(weekly-report|send-scheduled-reports)\/route/.test(fs.readFileSync(f, 'utf8'))).map(f => '/' + path.dirname(f).split(path.sep).slice(2).join('/'))
    expect(dispatch).toHaveLength(2)
    expect(dispatch.filter(u => !covered(u))).toEqual([])
  })
})
