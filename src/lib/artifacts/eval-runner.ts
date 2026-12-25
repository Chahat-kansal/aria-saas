// BRAIN-8 P4 — runs one artifact eval task through the REAL engine: real spec normalisation, real
// ledger assembly (from fixture source outputs), real templates, real deterministic checks, real
// status decision. Only the edges are replaced: the writer's reply is replayed, the critic passes,
// Chromium is stubbed (its output is bytes, not judged here), and the store is an in-memory table
// that enforces the business scoping the real queries do (`.eq('business_id', …)`).

import { createArtifact, editArtifact, type EngineDeps } from './engine'
import { normaliseSpec } from './spec'
import { checkRenderedText, htmlToText } from './guards'
import type { ArtifactKind, ArtifactLayout, ArtifactSpec } from './types'
import { brandKitFromRows } from './design/brand-kit'
import type { LedgerSources } from './data-ledger'

export interface ArtifactEvalInput {
  request: string
  artifactKind: ArtifactKind
  writerSpec: Record<string, unknown> | null
  writerError?: string
  sources: { dashboard?: Record<string, unknown>; snapshotFacts?: Record<string, unknown>; products?: Array<Record<string, unknown>> }
  /** PARITY-7/8 — the layout the request routes to (default: the kind's layout). */
  layout?: ArtifactLayout
  /** PARITY-7 P1 — the business's brand kit rows (businesses.logo_url + the default menu's brand_kit). */
  brand?: { logo_url?: string | null; menuKit?: Record<string, unknown> | null }
}

export const EVAL_BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const OTHER_BID = '99999999-9999-4999-8999-999999999999'
const AID = 'a0000000-0000-4000-8000-000000000008'

export async function runArtifactEvalTask(t: ArtifactEvalInput) {
  const heads = new Map<string, { business_id: string; status: string; current_version_id: string | null; title: string }>()
  const versions: Array<Record<string, unknown>> = []
  const paths: string[] = []
  const files = new Map<string, Buffer>()

  const sources: LedgerSources = {
    snapshot: t.sources.snapshotFacts ? async () => ({ facts: t.sources.snapshotFacts!, computed_at: '2026-12-20T03:00:00Z', unknown_fields: [] }) : undefined,
    dashboard: t.sources.dashboard ? async () => t.sources.dashboard as never : undefined,
    products: t.sources.products ? async () => t.sources.products as never : undefined,
  }
  const deps: EngineDeps = {
    ledgerSources: sources,
    writeSpec: async (p) => (t.writerSpec ? { spec: normaliseSpec(t.writerSpec, { kind: p.kind, layout: p.layout, title: 'Untitled' }), error: null } : { spec: null, error: t.writerError ?? 'the writer did not answer' }),
    critiquePage: async () => ({ ok: true, issues: [], checked: true }),
    renderInProcess: async () => ({ pdf: Buffer.from('%PDF-1.7 eval'), png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) }),
    sandboxEnabled: () => false, freeDesign: () => false,
    persistLedger: async () => 'stored',
    loadBrandKit: async () => brandKitFromRows({ name: 'Sip Café', logo_url: t.brand?.logo_url ?? null }, t.brand?.menuKit ?? null),
    // PARITY-7/8 — the dedicated pipelines (board, tool_app) replay the recorded model reply the same way.
    draftDedicated: async () => (t.writerSpec ? { data: t.writerSpec, error: null } : { data: null, error: t.writerError ?? 'the writer did not answer' }),
    now: () => new Date('2026-12-20T03:00:00Z'),
    tz: 'Australia/Melbourne',
    store: {
      createHead: async (p) => { heads.set(AID, { business_id: p.businessId, status: 'generating', current_version_id: null, title: p.title }); return AID },
      readHead: async (bid, id) => {
        const h = heads.get(id)
        if (!h || h.business_id !== bid) return null // the real query is scoped .eq('business_id', bid)
        return { id, business_id: bid, title: h.title, task_prompt: t.request, output_kind: t.artifactKind, status: h.status as never, status_note: null, kind_detail: null, current_version_id: h.current_version_id, render_html: null, data_snapshot: null, error_message: null, created_at: '2026-12-20T03:00:00Z', conversation_id: null }
      },
      readVersion: async (bid, id, ref) => (versions.find(v => v.business_id === bid && v.artifact_id === id && (ref.id ? v.id === ref.id : v.version_no === ref.no)) as never) ?? null,
      nextVersionNo: async () => versions.length + 1,
      uploadVersionFiles: async (bid, aid, n, fs) => fs.map(f => {
        const path = bid + '/' + aid + '/v' + n + '/' + f.name
        paths.push(path); files.set(path, f.bytes)
        return { name: f.name, path, bytes: f.bytes.length, sha256: '0'.repeat(64), mime: f.mime }
      }),
      insertVersion: async (row) => { const id = 'v' + row.version_no; versions.push({ ...row, id }); return id },
      updateHead: async (bid, aid, patch) => { const h = heads.get(aid); if (h && h.business_id === bid) heads.set(aid, { ...h, status: patch.status, current_version_id: patch.current_version_id ?? h.current_version_id }) },
      downloadArtifactFile: async (bid, aid, n, name) => files.get(bid + '/' + aid + '/v' + n + '/' + name) ?? null,
    },
  }
  const o = await createArtifact({ businessId: EVAL_BID, userId: null, conversationId: null, request: t.request, kind: t.artifactKind, layout: t.layout, title: 'Eval' }, deps)
  const html = o.html ?? ''
  const pageText = htmlToText(html)
  const specBuf = files.get(EVAL_BID + '/' + AID + '/v1/ledger.json')
  const ledger = specBuf ? JSON.parse(specBuf.toString('utf8')) : null
  const unledgeredPageFigures = ledger ? checkRenderedText(pageText, ledger).filter(i => i.code === 'unverified_figure').map(i => i.detail) : []
  const cross = await editArtifact({ businessId: OTHER_BID, userId: null, artifactId: AID, instruction: 'steal it' }, deps)
  return {
    status: o.status, note: o.statusNote, pageText, unledgeredPageFigures, paths, businessId: EVAL_BID,
    crossBusinessEdit: cross.ok ? 200 : cross.status,
    spec: null as ArtifactSpec | null,
  }
}
