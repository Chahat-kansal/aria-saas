import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ARTIFACT_KINDS, ARTIFACT_STATUSES, SOURCE_KINDS, type ArtifactLedger, type ArtifactSpec, type ArtifactCheckIssue } from './types'
import { normaliseSpec, specFigureKeys } from './spec'
import { scrubModelText, scrubDietaryClaims, checkRenderedText, htmlToText } from './guards'
import { renderArtifactHtml } from './render/html'
import { assembleLedger } from './data-ledger'
import { TurnLedger } from '@/lib/aria/evidence/ledger'
import { detectArtifactRequest, formatsFor } from './kinds'
import { decideStatus, createArtifact, editArtifact, MAX_LOOK_ROUNDS, type EngineDeps } from './engine'
import { honestNote, artifactFilePath } from './store'
import { bindModelHtml } from './sandbox-path'
import { lockPreviewHtml } from './preview'
import { buildDocx, buildPptx, buildXlsx, buildCsv } from './export/office'

/**
 * BRAIN-8 P1 — the artifact pipeline. Every test here names the rule it holds:
 *   numbers come ONLY from the ledger · unknown stays "unknown" · statuses are honest · files are
 *   owner-scoped by path · the in-process path runs no model-written code.
 */

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const AID = '11111111-2222-4333-8444-555555555555'

export const LEDGER: ArtifactLedger = {
  business_id: BID, business_name: 'Sip Café', tz: 'Australia/Melbourne', generated_at: '2026-12-20T03:00:00Z', unknown: ['Labour cost — last 7 days'],
  figures: {
    revenue_7d: { key: 'revenue_7d', label: 'Revenue — last 7 days', value: 4446.9, unit: 'AUD', source_id: 'dashboard', as_of: '2026-12-20' },
    revenue_change_7d_pct: { key: 'revenue_change_7d_pct', label: 'Revenue change vs the 7 days before', value: 12.5, unit: 'percent', source_id: 'derived:revenue_change', as_of: '2026-12-20' },
    labour_cost_7d: { key: 'labour_cost_7d', label: 'Labour cost — last 7 days', value: null, unit: 'AUD', source_id: 'snapshot', as_of: '2026-12-20' },
  },
  tables: {
    price_list: {
      key: 'price_list', label: 'Price list (from your products)', source_id: 'pos_products', as_of: '2026-12-20T03:00:00Z',
      columns: [{ key: 'product', label: 'Item', unit: 'text' }, { key: 'category', label: 'Category', unit: 'text' }, { key: 'price', label: 'Price', unit: 'AUD' }, { key: 'allergens', label: 'Allergens', unit: 'text' }],
      rows: [{ product: 'Flat white', category: 'Coffee', price: 5, allergens: null }, { product: 'Banana bread', category: 'Food', price: 6.5, allergens: 'gluten, egg' }, { product: 'Muffin', category: 'Food', price: null, allergens: null }],
    },
    daily_revenue_7d: {
      key: 'daily_revenue_7d', label: 'Revenue by day', source_id: 'dashboard', as_of: null,
      columns: [{ key: 'date', label: 'Day', unit: 'date' }, { key: 'revenue', label: 'Revenue', unit: 'AUD' }],
      rows: [{ date: '2026-12-18', revenue: 655.8 }, { date: '2026-12-19', revenue: 901.35 }],
    },
  },
}

const theme = { palette: 'aria', density: 'balanced', headline_scale: 'normal' } as const
const REPORT: ArtifactSpec = {
  version: 1, kind: 'pdf', layout: 'report', title: 'Week 3', theme: { ...theme }, gaps: [], blocked: null,
  blocks: [
    { type: 'kpis', figures: ['revenue_7d', 'labour_cost_7d'] },
    { type: 'paragraph', text: 'Takings were {{fig:revenue_7d}}, up {{fig:revenue_change_7d_pct}}. We probably made $9,999 profit, a 40% margin.' },
    { type: 'chart', chart: 'bar', table: 'daily_revenue_7d', title: 'By day' },
  ],
}
const MENU: ArtifactSpec = {
  version: 1, kind: 'menu', layout: 'menu', title: 'Menu', theme: { ...theme }, gaps: [], blocked: null,
  blocks: [{ type: 'menu_section', title: 'Food', table: 'price_list', category: 'Food', note: 'Totally gluten-free and safe for coeliacs. Baked daily.' }],
}

describe('BRAIN-8 · the engine literals match the LIVE CHECK lists (DDL-PACK-PARITY 07)', () => {
  const ddl = readFileSync(join(__dirname, '..', '..', '..', 'supabase', 'migrations', '20261220082350_parity_07_artifact_versions.sql'), 'utf8')
  it('every artifact kind, status and source kind is allowed by the migration', () => {
    for (const k of ARTIFACT_KINDS) expect(ddl).toContain("'" + k + "'")
    for (const s of ARTIFACT_STATUSES) expect(ddl).toContain("'" + s + "'")
    for (const s of SOURCE_KINDS) expect(ddl).toContain("'" + s + "'")
  })
})

describe('numbers come only from the ledger', () => {
  it('scrubModelText replaces typed money and percentages with "unknown" and keeps {{fig:…}}', () => {
    const r = scrubModelText('Up {{fig:revenue_change_7d_pct}} to $1,200.50 (12%), on 3 days at 7am in 2026.')
    expect(r.text).toBe('Up {{fig:revenue_change_7d_pct}} to unknown (unknown), on 3 days at 7am in 2026.')
    expect(r.removed).toEqual(['$1,200.50', '12%'])
  })

  it('the rendered report prints ledger values, never the model\'s typed figures', () => {
    const issues: ArtifactCheckIssue[] = []
    const r = renderArtifactHtml(REPORT, LEDGER, issues, { now: new Date('2026-12-20T03:00:00Z') })
    expect(r.text).toContain('A$4,446.90')
    expect(r.text).toContain('12.5%')
    expect(r.text).not.toContain('9,999')
    expect(r.text).not.toContain('40%')
    expect(issues.filter(i => i.code === 'unverified_figure')).toHaveLength(2)
    expect(checkRenderedText(r.text, LEDGER)).toEqual([])
  })

  it('checkRenderedText flags a figure that is not in the ledger, and raw tokens', () => {
    expect(checkRenderedText('Revenue A$4,446.90 and A$777.00', LEDGER).map(i => i.code)).toEqual(['unverified_figure'])
    expect(checkRenderedText('Total: undefined', LEDGER).map(i => i.code)).toEqual(['raw_token'])
    expect(checkRenderedText('Total: {{fig:x}}', LEDGER).map(i => i.code)).toEqual(['raw_token'])
  })

  it('menu prices come from pos_products (price_list) only; a missing price says so', () => {
    const issues: ArtifactCheckIssue[] = []
    const r = renderArtifactHtml(MENU, LEDGER, issues)
    expect(r.text).toContain('Banana bread')
    expect(r.text).toContain('A$6.50')
    expect(r.text).toContain('price unknown')
    expect(r.text).not.toContain('Flat white') // other category
    expect(checkRenderedText(r.text, LEDGER)).toEqual([])
  })
})

describe('unknown stays unknown', () => {
  it('a null figure renders as the word "unknown", never 0', () => {
    const issues: ArtifactCheckIssue[] = []
    const r = renderArtifactHtml(REPORT, LEDGER, issues)
    expect(r.text).toMatch(/Labour cost — last 7 days unknown/)
    expect(r.text).not.toMatch(/Labour cost — last 7 days A\$0/)
    expect(issues.some(i => i.code === 'unknown_figure')).toBe(true)
  })

  it('the ledger keeps null snapshot facts null, and a change against a zero baseline is null', () => {
    const turn = new TurnLedger('00000000-0000-4000-8000-000000000008')
    const l = assembleLedger({
      businessId: BID, businessName: null, now: new Date('2026-12-20T03:00:00Z'), failed: [],
      snapshot: { facts: { business: { name: 'Sip Café', timezone: 'Australia/Melbourne' }, takings: { today: null }, labour_7d: { cost: null } }, computed_at: '2026-12-20T03:00:00Z', unknown_fields: ['labour_7d.cost'] },
      dashboard: { rev7: 100, rev30: 400, revPrev7: 0, revPrev30: 300, txCount7: 5, lowStock: 0, daily: [], topProducts: [] },
      products: undefined, evidence: undefined,
    }, turn)
    expect(l.figures.takings_today!.value).toBeNull()
    expect(l.figures.labour_cost_7d!.value).toBeNull()
    expect(l.figures.revenue_change_7d_pct!.value).toBeNull()
    expect(l.figures.revenue_change_30d_pct!.value).toBe(33.3)
    expect(l.business_name).toBe('Sip Café')
    expect(l.unknown).toContain('labour_7d.cost')
    // every figure names a source the turn ledger actually recorded
    const ids = new Set(turn.entries().map(e => e.sourceId))
    for (const f of Object.values(l.figures)) expect(ids.has(f.source_id)).toBe(true)
  })

  it('a source that failed is named, not silently empty', () => {
    const l = assembleLedger({ businessId: BID, businessName: null, now: new Date(), failed: ['dashboard'], snapshot: undefined, dashboard: undefined, products: undefined, evidence: undefined }, new TurnLedger('00000000-0000-4000-8000-000000000009'))
    expect(l.unknown).toContain('dashboard could not be read')
  })
})

describe('ALLERGEN HARD RULE — no model dietary claims', () => {
  it('removes a model sentence claiming dietary safety; keeps the rest', () => {
    const r = scrubDietaryClaims('Totally gluten-free and safe for coeliacs. Baked daily.')
    expect(r.text).toBe('Baked daily.')
  })
  it('the menu prints only the owner-entered allergens column', () => {
    const issues: ArtifactCheckIssue[] = []
    const r = renderArtifactHtml(MENU, LEDGER, issues)
    expect(r.text).not.toMatch(/coeliac/i)
    expect(r.text).toContain('Allergens: gluten, egg')
    expect(issues.some(i => i.code === 'allergen_claim')).toBe(true)
  })
})

describe('the spec is re-read into a closed shape', () => {
  it('drops unknown block types and bad keys; defaults enums', () => {
    const s = normaliseSpec({ title: 'X', layout: 'nope', blocks: [{ type: 'script', text: 'x' }, { type: 'kpis', figures: ['ok_key', 'Bad Key!'] }, { type: 'paragraph', text: '' }], theme: { palette: 'neon', accent: 'red' } }, { kind: 'menu', title: 'T' })
    expect(s.layout).toBe('menu')
    expect(s.blocks).toEqual([{ type: 'kpis', figures: ['ok_key'] }])
    expect(s.theme.palette).toBe('aria')
    expect(s.theme.accent).toBeUndefined()
    expect(specFigureKeys(s).figures).toEqual(['ok_key'])
  })
})

describe('honest statuses', () => {
  const base = { writerError: null, rendered: true, pdfError: null, issues: [] as ArtifactCheckIssue[], lookOk: true as boolean | null, usedSandboxFallback: null }
  it('writer failure → failed with a plain note', () => {
    const d = decideStatus({ ...base, spec: null, writerError: 'timeout' })
    expect(d.status).toBe('failed'); expect(d.note).toMatch(/timeout/)
  })
  it('blocked → needs_input with the reason', () => {
    expect(decideStatus({ ...base, spec: { ...REPORT, blocked: { status: 'needs_input', reason: 'Which week?' } } })).toEqual({ status: 'needs_input', note: 'Which week?' })
  })
  it('an unknown figure or a removed figure → partial, never ready', () => {
    const d = decideStatus({ ...base, spec: REPORT, issues: [{ code: 'unknown_figure', detail: 'Labour cost is unknown (no verified figure)' }] })
    expect(d.status).toBe('partial'); expect(d.note).toMatch(/unknown/)
  })
  it('clean → ready; no review → ready but says so', () => {
    expect(decideStatus({ ...base, spec: REPORT }).status).toBe('ready')
    expect(decideStatus({ ...base, spec: REPORT, lookOk: null }).note).toMatch(/not machine-reviewed/)
  })
  it('the store refuses partial/unable/needs_input without a note (mirrors the DB CHECK)', () => {
    expect(() => honestNote('partial', '  ')).toThrow()
    expect(honestNote('ready', null)).toBeNull()
  })
})

describe('owner-scoped storage paths', () => {
  it('every file path starts with the business id; unsafe names are refused', () => {
    expect(artifactFilePath(BID, AID, 2, 'artifact.pdf')).toBe(BID + '/' + AID + '/v2/artifact.pdf')
    expect(() => artifactFilePath(BID, AID, 2, '../x.pdf')).toThrow()
    expect(() => artifactFilePath('not-a-uuid', AID, 1, 'artifact.pdf')).toThrow()
  })
})

describe('"make me a …" routing', () => {
  it('claims document asks', () => {
    expect(detectArtifactRequest('Make me a summer menu')?.kind).toBe('menu')
    expect(detectArtifactRequest('Can you create a slide deck for the bank?')?.kind).toBe('slides')
    expect(detectArtifactRequest('Write an opening and closing SOP')?.layout).toBe('letter')
    expect(detectArtifactRequest('I need a PDF report of this week')?.kind).toBe('pdf')
    expect(detectArtifactRequest('make me a printable poster for Christmas hours')?.layout).toBe('poster')
  })
  it('leaves how-to questions, exports, dashboards and image posters on their own paths', () => {
    expect(detectArtifactRequest('How do I make a menu?')).toBeNull()
    expect(detectArtifactRequest('Export my customers to Excel')).toBeNull()
    expect(detectArtifactRequest('Create a dashboard of sales')).toBeNull()
    expect(detectArtifactRequest('Make me a poster for our sale')).toBeNull()
    expect(detectArtifactRequest('What is on my menu?')).toBeNull()
  })
  it('formats per kind', () => {
    expect(formatsFor('slides', true)).toContain('pptx')
    expect(formatsFor('document', false)).toContain('docx')
    expect(formatsFor('document', false)).not.toContain('xlsx')
  })
})

describe('sealed path: model HTML is bound by code', () => {
  it('strips scripts/handlers/external refs, fills markers from the ledger, scrubs typed figures', () => {
    const issues: ArtifactCheckIssue[] = []
    const out = bindModelHtml('<html><head><link href="https://evil.example/x.css"></head><body onload="x()"><script>fetch("x")</script><p>We made $5,000 or <span data-fig="revenue_7d"></span></p><span data-fig="nope"></span><table data-table="price_list"></table></body></html>', REPORT, LEDGER, issues)
    expect(out).not.toMatch(/<script/i); expect(out).not.toMatch(/onload/i); expect(out).not.toMatch(/evil\.example/)
    expect(out).toContain('A$4,446.90'); expect(out).not.toContain('5,000')
    expect(out).toContain('Banana bread')
    expect(issues.map(i => i.code)).toEqual(expect.arrayContaining(['unverified_figure', 'unknown_key']))
  })
})

describe('preview isolation', () => {
  it('interactive previews get a no-network CSP first in <head>; documents are untouched', () => {
    const locked = lockPreviewHtml('<html><head><title>x</title></head></html>', true)
    expect(locked).toMatch(/<head><meta http-equiv="Content-Security-Policy" content="default-src 'none';[^"]*connect-src 'none'/)
    expect(lockPreviewHtml('<html><head></head></html>', false)).toBe('<html><head></head></html>')
  })
})

describe('Word / PowerPoint / Excel files', () => {
  it('are real OOXML zips carrying ledger figures and "unknown"', async () => {
    const JSZip = (await import('jszip')).default
    const docx = await buildDocx(REPORT, LEDGER, [])
    const pptx = await buildPptx({ ...REPORT, layout: 'deck', slides: [{ title: 'Numbers', blocks: [{ type: 'kpis', figures: ['revenue_7d', 'labour_cost_7d'] }] }] }, LEDGER, [])
    const xlsx = await buildXlsx({ ...REPORT, kind: 'spreadsheet' }, LEDGER, [])
    for (const b of [docx, pptx, xlsx]) expect(b.subarray(0, 2).toString('latin1')).toBe('PK')
    const docXml = await (await JSZip.loadAsync(docx)).file('word/document.xml')!.async('string')
    expect(docXml).toContain('A$4,446.90'); expect(docXml).toContain('unknown'); expect(docXml).not.toContain('9,999')
    const slideXml = await (await JSZip.loadAsync(pptx)).file('ppt/slides/slide2.xml')!.async('string')
    expect(slideXml).toContain('A$4,446.90'); expect(slideXml).toContain('unknown')
    const z = await JSZip.loadAsync(xlsx)
    const sheets = await Promise.all(Object.keys(z.files).filter(f => /xl\/worksheets\/sheet\d+\.xml$/.test(f)).map(f => z.file(f)!.async('string')))
    expect(sheets.join('')).toMatch(/<f>SUM\(B2:B3\)<\/f>/) // a live formula over the daily table
    expect(buildCsv(MENU, LEDGER)).toContain('Banana bread')
  })
})

/* ── the engine end to end, with fakes for the model, the renderer and the store ─────────────── */

function fakeDeps(over: Partial<EngineDeps> = {}) {
  const heads: Record<string, Record<string, unknown>> = {}
  const versions: Record<string, unknown>[] = []
  const files: Record<string, Buffer> = {}
  const deps: EngineDeps = {
    ledgerSources: {
      snapshot: async () => ({ facts: { business: { name: 'Sip Café', timezone: 'Australia/Melbourne' }, takings: { last_7d: { revenue: 4446.9, transaction_count: 212 } } }, computed_at: '2026-12-20T03:00:00Z', unknown_fields: [] }),
      dashboard: async () => ({ rev7: 4446.9, rev30: 15000, revPrev7: 3954, revPrev30: 14000, txCount7: 212, lowStock: 0, daily: [{ date: '2026-12-19', revenue: 901.35, tx: 44 }], topProducts: [['Flat white', 1180.5]] }),
      products: async () => [{ id: 'p1', name: 'Flat white', price: 5, category: 'Coffee', allergens: null }],
    },
    writeSpec: vi.fn(async () => ({ spec: { ...REPORT, blocks: [{ type: 'kpis', figures: ['revenue_7d'] }, { type: 'paragraph', text: 'Takings {{fig:revenue_7d}}.' }] } as ArtifactSpec, error: null })),
    critiquePage: vi.fn(async () => ({ ok: true, issues: [], checked: true })),
    renderInProcess: vi.fn(async () => ({ pdf: Buffer.from('%PDF-1.7 fake'), png: Buffer.from([0x89, 0x50, 0x4e, 0x47]) })),
    sandboxEnabled: () => false, freeDesign: () => false,
    persistLedger: vi.fn(async () => 'stored' as const),
    // PARITY-7 P1 — the brand kit reader is faked here so the engine tests never touch the database.
    loadBrandKit: vi.fn(async () => ({ name: 'Sip Café', logoUrl: null, logoEmoji: null, accent: null, font: null, sources: [] })),
    store: {
      createHead: async () => { heads[AID] = { status: 'generating' }; return AID },
      readHead: async () => ({ id: AID, business_id: BID, title: 'Week 3', task_prompt: 'make me a report', output_kind: 'pdf', status: (heads[AID]?.status ?? 'ready') as never, status_note: null, kind_detail: null, current_version_id: 'v-1', render_html: null, data_snapshot: null, error_message: null, created_at: new Date().toISOString(), conversation_id: null }),
      readVersion: async () => ({ id: 'v-1', artifact_id: AID, version_no: 1 } as never),
      nextVersionNo: async () => versions.length + 1,
      uploadVersionFiles: async (_b, _a, n, fs) => fs.map(f => { files['v' + n + '/' + f.name] = f.bytes; return { name: f.name, path: BID + '/' + AID + '/v' + n + '/' + f.name, bytes: f.bytes.length, sha256: 'a'.repeat(64), mime: f.mime } }),
      insertVersion: async (row) => { versions.push(row); return 'v-' + row.version_no },
      updateHead: async (_b, _a, patch) => { heads[AID] = { ...heads[AID], ...patch } },
      downloadArtifactFile: async (_b, _a, n, name) => files['v' + n + '/' + name] ?? null,
    },
    ...over,
  }
  return { deps, heads, versions, files }
}

describe('engine — create, look-and-fix, edit', () => {
  const req = { businessId: BID, userId: null, conversationId: null, request: 'make me a PDF report', kind: 'pdf' as const, title: 'Report' }

  it('saves a ready version with every file, the evidence turn, and points the head at it', async () => {
    const { deps, heads, versions, files } = fakeDeps()
    const o = await createArtifact(req, deps)
    expect(o.status).toBe('ready')
    expect(o.formats).toEqual(expect.arrayContaining(['pdf', 'png', 'html', 'docx', 'xlsx']))
    expect(versions[0]).toMatchObject({ version_no: 1, status: 'ready', source_kind: 'html', created_by: 'aria' })
    expect((versions[0] as { evidence_turn_id: string }).evidence_turn_id).toMatch(/^[0-9a-f-]{36}$/)
    expect((versions[0] as { render_path: string }).render_path.startsWith(BID + '/')).toBe(true)
    expect(heads[AID]).toMatchObject({ status: 'ready', current_version_id: 'v-1' })
    expect(String(files['v1/artifact.html'])).toContain('A$4,446.90')
    expect(files['v1/spec.json']).toBeDefined()
  })

  it('look-and-fix: a failing review sends the issues back to the writer, at most ' + MAX_LOOK_ROUNDS + ' reviews', async () => {
    const critique = vi.fn(async () => ({ ok: false, issues: ['the table overflows the page'], checked: true }))
    const { deps } = fakeDeps({ critiquePage: critique })
    const o = await createArtifact(req, deps)
    expect(critique).toHaveBeenCalledTimes(MAX_LOOK_ROUNDS)
    expect(deps.writeSpec).toHaveBeenCalledTimes(MAX_LOOK_ROUNDS) // 1 plan + 2 fixes
    expect((deps.writeSpec as ReturnType<typeof vi.fn>).mock.calls[1]![0].critique).toEqual(['the table overflows the page'])
    expect(o.status).toBe('partial')
    expect(o.statusNote).toMatch(/layout review still had concerns/)
  })

  it('no PDF → partial with a plain note; other files still saved', async () => {
    const { deps } = fakeDeps({ renderInProcess: vi.fn(async () => { throw new Error('chromium missing') }) })
    const o = await createArtifact(req, deps)
    expect(o.status).toBe('partial')
    expect(o.statusNote).toMatch(/PDF could not be produced/)
    expect(o.formats).toContain('docx')
    expect(o.formats).not.toContain('pdf')
  })

  it('writer failure → failed version and head, never "ready"', async () => {
    const { deps, heads } = fakeDeps({ writeSpec: vi.fn(async () => ({ spec: null, error: 'the writer model did not answer' })) })
    const o = await createArtifact(req, deps)
    expect(o.status).toBe('failed')
    expect(heads[AID]!.status).toBe('failed')
  })

  it('an edit creates version 2 with the instruction; a FAILED edit leaves the head on the good version', async () => {
    const { deps, heads, versions } = fakeDeps()
    await createArtifact(req, deps)
    const ok = await editArtifact({ businessId: BID, userId: null, artifactId: AID, instruction: 'bigger headline' }, deps)
    expect(ok.ok && ok.outcome.versionNo).toBe(2)
    expect(versions[1]).toMatchObject({ edit_instruction: 'bigger headline', created_by: 'owner', parent_version_id: 'v-1' })
    expect((deps.writeSpec as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0].prior).toBeTruthy()
    deps.writeSpec = vi.fn(async () => ({ spec: null, error: 'boom' }))
    const bad = await editArtifact({ businessId: BID, userId: null, artifactId: AID, instruction: 'x y' }, deps)
    expect(bad.ok && bad.outcome.status).toBe('failed')
    expect(heads[AID]!.current_version_id).toBe('v-2')
    expect(heads[AID]!.status).toBe('ready')
  })

  it('the in-process path never runs model-written code: the designer model is not called when the sandbox is off', async () => {
    const designer = vi.fn()
    const { deps } = fakeDeps({ writeSourceHtml: designer as never })
    await createArtifact(req, deps)
    expect(designer).not.toHaveBeenCalled()
    expect(deps.renderInProcess).toHaveBeenCalled()
  })

  it('sandbox ON: the designer writes HTML, the sealed renderer prints it; a sandbox failure falls back, labelled', async () => {
    const designer = vi.fn(async () => ({ html: '<!DOCTYPE html><html><head></head><body><h1>Hi</h1><span data-fig="revenue_7d"></span></body></html>', error: null }))
    const sealed = vi.fn(async () => ({ ok: true, pdf: Buffer.from('%PDF-1.7'), png: Buffer.from([0x89]), error: null, cost_usd: 0.0016 }))
    const { deps, files } = fakeDeps({ sandboxEnabled: () => true, writeSourceHtml: designer as never, renderInSandbox: sealed as never })
    const o = await createArtifact(req, deps)
    expect(o.renderedBy).toBe('sandbox')
    expect(String(files['v1/artifact.html'])).toContain('A$4,446.90')
    expect(deps.renderInProcess).not.toHaveBeenCalled()
    const broken = fakeDeps({ sandboxEnabled: () => true, writeSourceHtml: designer as never, renderInSandbox: vi.fn(async () => ({ ok: false, pdf: null, png: null, error: 'snapshot missing', cost_usd: null })) as never })
    const o2 = await createArtifact(req, broken.deps)
    expect(o2.renderedBy).toBe('in_process')
    expect(o2.statusNote).toMatch(/standard templates/)
  })
})

it('htmlToText drops script and style', () => {
  expect(htmlToText('<style>a{}</style><script>x=1</script><p>Hi &amp; bye</p>')).toBe('Hi & bye')
})
