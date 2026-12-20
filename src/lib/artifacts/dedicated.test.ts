import { describe, it, expect, vi } from 'vitest'
import type { ArtifactCheckIssue, ArtifactLedger } from './types'
import { normaliseBoard, boardMarkdown, boardSource, boardFromSource, boardHtml, BOARD_RE } from './board/board'
import { pickTiles, liveTiles, cleanTileKeys, LIVE_RE } from './live/live'
import { ariaExpr, EXPR_SRC } from './mini-app/expr'
import { normaliseToolApp, checkFormula } from './mini-app/spec'
import { toolAppHtml, jsonForScript } from './mini-app/runtime'
import { applyPut, checkValue, kvFromSnapshot, entriesCsv, KV_MAX_ENTRIES } from './mini-app/kv'
import { dedicatedStatus, dedicatedSource, dedicatedFromSource, appProducts, liveHtml } from './dedicated'
import { createArtifact, editArtifact, refreshArtifact, type EngineDeps } from './engine'
import { detectArtifactRequest, provisionalTitle } from './kinds'
import { PALETTES } from './design/tokens'
import { NO_NETWORK_CSP, lockPreviewHtml } from './preview'

/**
 * PARITY-7 P3 (C7) plan board · PARITY-8 P4 (C8) live numbers · P5 (C13/C14) mini-apps with saved data.
 * Rules held: model text is scrubbed (no typed figures, no dietary claims) · figures come only from the
 * ledger, unknown stays unknown · formulas are parsed, never eval'd · saved data is scoped and append-only.
 */

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const AID = '22222222-3333-4444-8555-666666666666'
const LEDGER: ArtifactLedger = {
  business_id: BID, business_name: 'Sip Café', tz: 'Australia/Melbourne', generated_at: '2026-12-20T03:00:00Z', unknown: ['Labour cost — last 7 days'],
  figures: {
    takings_last_7d: { key: 'takings_last_7d', label: 'Takings — last 7 days', value: 4446.9, unit: 'AUD', source_id: 'snapshot', as_of: '2026-12-20T03:00:00Z' },
    takings_today: { key: 'takings_today', label: 'Takings — today', value: 758, unit: 'AUD', source_id: 'snapshot', as_of: '2026-12-20T03:00:00Z' },
    revenue_change_7d_pct: { key: 'revenue_change_7d_pct', label: 'Revenue change vs the 7 days before', value: 12.5, unit: 'percent', source_id: 'derived:revenue_change', as_of: null },
    labour_cost_7d: { key: 'labour_cost_7d', label: 'Labour cost — last 7 days', value: null, unit: 'AUD', source_id: 'snapshot', as_of: null },
  },
  tables: {
    price_list: { key: 'price_list', label: 'Price list', source_id: 'pos_products', as_of: '2026-12-20T03:00:00Z', columns: [], rows: [{ product: 'Banana bread', category: 'Food', price: 6.5, allergens: null }, { product: 'Muffin', category: 'Food', price: null, allergens: null }, { product: 'banana bread', category: 'Food', price: 9, allergens: null }] },
  },
}

/* ── P3 board ─────────────────────────────────────────────────────────────────────────────────── */

describe('plan board — shape and grounding', () => {
  const draft = {
    title: 'Christmas week', columns: [{ title: 'Mon 22' }, { title: 'Tue 23' }],
    notes: [
      { column: 'Mon 22', text: 'Last week did {{fig:takings_last_7d}} — roster 2 extra on Tuesday', color: 'green' },
      { column: 'Tue 23', text: 'Push the $4 mince pie special, margins are 70%', color: 'pink' },
      { column: 'Tue 23', text: 'Advertise the gluten-free range as coeliac safe' },
      { column: 'nowhere', text: 'Labour was {{fig:labour_cost_7d}}' },
      { column: 'Mon 22', text: '' },
    ],
    arrows: [{ from: 0, to: 1, label: 'then' }, { from: 0, to: 0 }, { from: 9, to: 1 }],
  }
  it('model notes: ledger figures resolved with their name; typed $/% become "unknown"; dietary claims removed', () => {
    const issues: ArtifactCheckIssue[] = []
    const b = normaliseBoard(draft, 'Plan', { fromModel: true, ledger: LEDGER, issues })
    expect(b.columns.map(c => c.title)).toEqual(['Mon 22', 'Tue 23'])
    expect(b.notes[0]!.text).toContain('A$4,446.90 (Takings — last 7 days)')
    expect(b.notes[1]!.text).not.toMatch(/\$4|70%/)
    expect(b.notes.map(n => n.text).join(' ')).not.toMatch(/coeliac|gluten-free/i)
    expect(b.notes.find(n => /Labour/.test(n.text))!.text).toContain('unknown')
    expect(b.notes.find(n => /Labour/.test(n.text))!.col).toBe(b.columns[0]!.id) // unknown column → first
    expect(b.arrows).toEqual([{ from: b.notes[0]!.id, to: b.notes[1]!.id, label: 'then' }]) // self/missing dropped
    expect(issues.map(i => i.code)).toEqual(expect.arrayContaining(['unverified_figure', 'allergen_claim', 'unknown_figure']))
  })
  it('the owner\'s own text is kept exactly (it is their board)', () => {
    const b = normaliseBoard({ title: 'Mine', columns: [{ id: 'a', title: 'A' }], notes: [{ id: 'n1', col: 'a', text: 'Charge $6 for the hamper, 20% off for locals' }] }, 'x', { fromModel: false })
    expect(b.notes[0]!.text).toBe('Charge $6 for the hamper, 20% off for locals')
  })
  it('caps sizes, refuses junk ids, gives a To do/Doing/Done board when there are no columns', () => {
    const b = normaliseBoard({ notes: Array.from({ length: 300 }, (_, i) => ({ id: '<script>', text: 'n' + i })) }, 'Plan', { fromModel: false })
    expect(b.columns.map(c => c.title)).toEqual(['To do', 'Doing', 'Done'])
    expect(b.notes).toHaveLength(200)
    expect(new Set(b.notes.map(n => n.id)).size).toBe(200)
    expect(b.notes.every(n => /^[a-z0-9_-]+$/.test(n.id))).toBe(true)
  })
  it('round-trips through the version source; markdown and page escape text', () => {
    const b = normaliseBoard({ title: 'X', columns: [{ title: '<b>A</b>' }], notes: [{ col: '<b>A</b>', text: '<img src=x onerror=alert(1)>' }] }, 'x', { fromModel: false })
    expect(boardFromSource(boardSource(b))).toEqual(b)
    expect(boardMarkdown(b)).toContain('- [ ] <img')
    const html = boardHtml(b, PALETTES.aria, 'Sip', '21/12/2026')
    expect(html).not.toContain('<img src=x'); expect(html).toContain('&lt;img')
  })
  it('is claimed only with a board word — a bare "plan …" stays with the planner', () => {
    expect(detectArtifactRequest('make me a plan board for the Christmas week')).toMatchObject({ layout: 'board', kind: 'other' })
    expect(detectArtifactRequest('can you put together a whiteboard for the menu launch')).toMatchObject({ layout: 'board' })
    expect(detectArtifactRequest('plan the Christmas week')).toBeNull()
    expect(BOARD_RE.test('kanban')).toBe(true)
    expect(provisionalTitle({ kind: 'other', layout: 'board', reason: 'board' }, 'make a plan board for Christmas')).toBe('Plan board — Christmas')
  })
})

/* ── P4 live numbers ──────────────────────────────────────────────────────────────────────────── */

describe('live numbers — certified figures only', () => {
  it('tiles carry the ledger value, its source and as-of; unknown is "unknown", never 0', () => {
    const tiles = liveTiles(LEDGER, ['takings_today', 'labour_cost_7d', 'gone_key'], { snapshot: 'getBusinessSnapshot', 'derived:revenue_change': 'derived' })
    expect(tiles[0]).toMatchObject({ display: 'A$758.00', unknown: false, source: { id: 'snapshot', name: expect.stringMatching(/Business snapshot/), as_of: '2026-12-20T03:00:00Z' } })
    expect(tiles[1]).toMatchObject({ display: 'unknown', unknown: true, value: null })
    expect(tiles[2]).toMatchObject({ display: 'unknown', unknown: true, source: { name: expect.stringMatching(/No longer available/) } })
    expect(tiles.map(t => t.display)).not.toContain('A$0.00')
  })
  it('picks tiles by code from the request, only keys the ledger has', () => {
    expect(pickTiles('live dashboard for sales', Object.keys(LEDGER.figures))).toEqual(['takings_today', 'takings_last_7d', 'revenue_change_7d_pct'])
    expect(pickTiles('labour', Object.keys(LEDGER.figures))).toEqual(['labour_cost_7d', 'takings_last_7d'])
    expect(cleanTileKeys(['a', 'a', 'Bad Key', 3, 'b'])).toEqual(['a', 'b'])
  })
  it('the static page escapes labels and says what unknown means', () => {
    const html = liveHtml('Live <x>', liveTiles(LEDGER, ['labour_cost_7d'], {}), PALETTES.aria, 'Sip', 'now')
    expect(html).toContain('Live &lt;x&gt;'); expect(html).toContain('"unknown" means it is not recorded yet')
  })
  it('"live dashboard" is claimed; a plain "dashboard" keeps the legacy view', () => {
    expect(detectArtifactRequest('make me a live dashboard of my sales')).toMatchObject({ layout: 'live_numbers', kind: 'chart' })
    expect(detectArtifactRequest('Create a dashboard of sales')).toBeNull()
    expect(LIVE_RE.test('certified numbers')).toBe(true)
  })
})

/* ── P5 mini-apps ─────────────────────────────────────────────────────────────────────────────── */

describe('the formula language (one parser, server and page)', () => {
  it('computes tip shares by hours, temperatures and waste cost', () => {
    expect(ariaExpr('round(tips * hours / sum(staff.hours), 2)').evaluate({ values: { tips: 300, hours: 5 }, groups: { staff: [{ hours: 5 }, { hours: 10 }] } })).toBe(100)
    expect(ariaExpr('if(temp > 5, 1, 0)').evaluate({ values: { temp: 6.2 }, groups: {} })).toBe(1)
    expect(ariaExpr('qty * price(item)').evaluate({ values: { qty: 3, item: 'Banana bread' }, groups: {}, prices: { 'Banana bread': 6.5 } })).toBe(19.5)
    expect(ariaExpr('qty * price(item)').evaluate({ values: { qty: 3, item: 'Muffin' }, groups: {}, prices: { Muffin: null } })).toBeNull() // no price → unknown, never 0
    expect(ariaExpr('a / b').evaluate({ values: { a: 1, b: 0 }, groups: {} })).toBeNull()
  })
  it('rejects anything that is not the language — no eval of model text', () => {
    for (const bad of ['alert(1)', 'fetch("x")', 'x +', '1; 2', 'sum(x)', 'a[0]', '`x`', 'a = 1']) expect(() => ariaExpr(bad), bad).toThrow()
    // "this.constructor" parses as a group field — and is refused because no such group exists.
    expect(checkFormula('this.constructor', new Set(), new Map())).toMatch(/group "this"/)
    expect(ariaExpr('constructor').evaluate({ values: {}, groups: {} })).toBeNull() // prototype names are not values
    expect(EXPR_SRC).not.toMatch(/\beval\(|new Function|Function\(/)
  })
  it('checkFormula refuses unknown keys and groups', () => {
    const groups = new Map([['staff', new Set(['hours'])]])
    expect(checkFormula('tips / count(staff)', new Set(['tips']), groups)).toBeNull()
    expect(checkFormula('tips / nope', new Set(['tips']), groups)).toMatch(/nope/)
    expect(checkFormula('sum(staff.wage)', new Set(), groups)).toMatch(/staff\.wage/)
  })
})

const TIP_APP = {
  title: 'Tip split', purpose: 'Split the tip jar by hours worked. Usually about $50 a day, 10% of sales.',
  fields: [{ key: 'tips', label: 'Tips in the jar', type: 'money', required: true }],
  groups: [{ key: 'staff', label: 'Staff on shift', min_rows: 2, fields: [{ key: 'name', label: 'Name', type: 'staff' }, { key: 'hours', label: 'Hours', type: 'number' }], outputs: [{ key: 'share', label: 'Share', formula: 'round(tips * hours / sum(staff.hours), 2)', unit: 'AUD' }] }],
  outputs: [{ key: 'total_hours', label: 'Total hours', formula: 'sum(staff.hours)', unit: 'hours' }, { key: 'broken', label: 'Broken', formula: 'tips * bonus', unit: 'AUD' }],
  rules: [{ when: 'tips < 0', message: 'Tips cannot be negative', tone: 'bad' }, { when: 'eval(1)', message: 'x' }],
  log: { enabled: true, entry_label: 'Save split', columns: ['tips', 'total_hours', 'nope'], summaries: [{ label: 'Days', agg: 'count' }, { label: 'Total tips', agg: 'sum', key: 'tips', unit: 'AUD' }] },
}

describe('mini-app spec — re-read into a closed shape', () => {
  it('keeps working formulas, drops broken ones as named gaps, scrubs typed money from prose', () => {
    const issues: ArtifactCheckIssue[] = []
    const a = normaliseToolApp(TIP_APP, 'Tool', issues)
    expect(a.groups[0]!.outputs.map(o => o.key)).toEqual(['share'])
    expect(a.outputs.map(o => o.key)).toEqual(['total_hours'])
    expect(a.gaps.join(' ')).toMatch(/"Broken" was left out: its formula refers to "bonus"/)
    expect(a.rules).toHaveLength(1)
    expect(a.log.columns).toEqual(['tips', 'total_hours'])
    expect(a.purpose).not.toMatch(/\$50|10%/)
    expect(issues.some(i => i.code === 'unverified_figure')).toBe(true)
  })
  it('refuses reserved/prototype keys and selects without options', () => {
    const a = normaliseToolApp({ fields: [{ key: 'constructor', type: 'number' }, { key: '__proto__', type: 'number' }, { key: 'kind', type: 'select', options: ['one'] }, { key: 'ok', type: 'number' }] }, 'T')
    expect(a.fields.map(f => f.key)).toEqual(['ok'])
  })
  it('model dietary wording in labels/help is removed (ALLERGEN HARD RULE)', () => {
    const a = normaliseToolApp({ fields: [{ key: 'dish', type: 'text', label: 'Dish', help: 'All our dishes are nut free and safe for allergies.' }] }, 'T')
    expect(a.fields[0]!.help ?? '').not.toMatch(/nut free|safe for allergies/i)
  })
})

describe('mini-app page — sandboxed, no network, prices from products only', () => {
  const app = normaliseToolApp({ title: 'Waste log', fields: [{ key: 'item', label: 'Item', type: 'product' }, { key: 'qty', label: 'Qty', type: 'number' }], outputs: [{ key: 'cost', label: 'Cost', formula: 'qty * price(item)', unit: 'AUD' }], log: { enabled: true, columns: ['item', 'qty', 'cost'] } }, 'T')
  const html = toolAppHtml(app, { businessName: 'Sip', palette: PALETTES.aria, products: appProducts(LEDGER), productsAsOf: '2026-12-20T03:00:00Z' })
  it('embeds the spec as non-executing JSON that cannot close its tag', () => {
    expect(jsonForScript({ t: '</script><script>alert(1)</script>' })).not.toContain('</script')
    expect(html).toContain('<script type="application/json" id="aria-app">')
    expect(html.match(/<script>/g)).toHaveLength(1) // the one fixed runtime
  })
  it('products come from the price list (first name wins); a missing price stays null', () => {
    expect(appProducts(LEDGER)).toEqual([{ id: 'Banana bread', name: 'Banana bread', price: 6.5 }, { id: 'Muffin', name: 'Muffin', price: null }])
    expect(html).toContain('Prices are from your product list as of 20/12/2026')
  })
  it('runs under the no-network CSP in an opaque-origin frame', () => {
    const locked = lockPreviewHtml(html, true)
    expect(locked).toContain(NO_NETWORK_CSP)
    expect(NO_NETWORK_CSP).toContain("connect-src 'none'")
  })
  it('the runtime only talks to its parent window, with three operations', () => {
    expect(html).toContain("window.parent.postMessage({ aria: 'mini-app-kv'")
    expect(html).toContain('if (ev.source !== window.parent) return')
    expect(html).not.toMatch(/fetch\(|XMLHttpRequest|localStorage|document\.cookie/)
  })
})

describe('mini-app saved data — append-only, capped, scoped by key', () => {
  it('appends log entries, replaces state, refuses duplicates and bad keys', () => {
    let s = kvFromSnapshot(null)
    const a = applyPut(s, 'log:abc1', { qty: 1 }, 't1'); expect(a.ok).toBe(true); if (a.ok) s = a.next
    expect(applyPut(s, 'log:abc1', { qty: 2 }, 't2')).toMatchObject({ ok: false, status: 409 })
    expect(applyPut(s, '../x', {}, 't')).toMatchObject({ ok: false, status: 400 })
    const st = applyPut(s, 'state', { last: 1 }, 't3'); expect(st.ok && st.next.entries).toHaveLength(2)
    if (st.ok) { const st2 = applyPut(st.next, 'state', { last: 2 }, 't4'); expect(st2.ok && st2.next.entries.filter(e => e.key === 'state')).toEqual([{ key: 'state', value: { last: 2 }, at: 't4' }]) }
    expect(s.rev).toBe(1)
  })
  it('caps the number of entries with a plain message', () => {
    const s = { entries: Array.from({ length: KV_MAX_ENTRIES }, (_, i) => ({ key: 'log:k' + String(i).padStart(4, '0'), value: {}, at: 't' })), rev: 5 }
    expect(applyPut(s, 'log:znew', {}, 't')).toMatchObject({ ok: false, status: 413, error: expect.stringMatching(/download them as CSV/) })
  })
  it('values are flat primitives only', () => {
    expect(checkValue({ a: 1, b: 'x', c: null, d: true }).ok).toBe(true)
    expect(checkValue({ a: { nested: 1 } }).ok).toBe(false)
    expect(checkValue([1]).ok).toBe(false)
    expect(checkValue({ 'Bad Key': 1 }).ok).toBe(false)
  })
  it('CSV export neutralises formula injection', () => {
    const app = normaliseToolApp({ fields: [{ key: 'note', type: 'text', label: 'Note' }], log: { enabled: true, columns: ['note'] } }, 'T')
    const csv = entriesCsv(app, [{ key: 'log:a1b2', value: { note: '=HYPERLINK("http://x")' }, at: '2026-12-20T01:00:00Z' }])
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`)
  })
  it('claims tip splits, waste logs and temperature sheets as tools', () => {
    expect(detectArtifactRequest('make me a tip-split calculator')).toMatchObject({ kind: 'mini_app', layout: 'tool_app' })
    expect(detectArtifactRequest('can you make a waste log')).toMatchObject({ layout: 'tool_app' })
    expect(detectArtifactRequest('I need a fridge temperature check sheet')).toMatchObject({ layout: 'tool_app' })
    expect(detectArtifactRequest('make me a mini app of my stock levels')).toMatchObject({ layout: 'mini_app' }) // the read-only table page stays
  })
})

/* ── the dedicated pipeline through the real engine ───────────────────────────────────────────── */

function fakeDeps(draft: Record<string, unknown> | null, over: Partial<EngineDeps> = {}) {
  const heads: Record<string, Record<string, unknown>> = {}
  const versions: Record<string, unknown>[] = []
  const deps: EngineDeps = {
    ledgerSources: {
      snapshot: async () => ({ facts: { business: { name: 'Sip Café', timezone: 'Australia/Melbourne' }, takings: { today: { revenue: 758, transaction_count: 35 }, last_7d: { revenue: 4446.9, transaction_count: 212 } }, labour_7d: { hours: null, cost: null } }, computed_at: '2026-12-20T03:00:00Z', unknown_fields: [] }),
      products: async () => [{ id: 'p1', name: 'Banana bread', price: 6.5, category: 'Food', allergens: null }],
    },
    draftDedicated: vi.fn(async () => (draft ? { data: draft, error: null, cost_cents: 0.2 } : { data: null, error: 'the model did not answer' })),
    renderInProcess: vi.fn(async () => ({ pdf: Buffer.from('%PDF'), png: Buffer.from([0x89]) })),
    persistLedger: async () => 'stored',
    loadBrandKit: async () => ({ name: 'Sip Café', logoUrl: null, logoEmoji: null, accent: null, font: null, sources: [] }),
    store: {
      createHead: async () => { heads[AID] = { status: 'generating', data_snapshot: null }; return AID },
      readHead: async () => ({ id: AID, business_id: BID, title: 'x', task_prompt: 'make me a tip split calculator', output_kind: 'mini_app', status: (heads[AID]?.status ?? 'ready') as never, status_note: null, kind_detail: null, current_version_id: (heads[AID]?.current_version_id as string) ?? null, render_html: null, data_snapshot: (heads[AID]?.data_snapshot as Record<string, unknown>) ?? null, error_message: null, created_at: new Date().toISOString(), conversation_id: null }),
      readVersion: async (_b, _a, ref) => (versions.find(v => v.id === ref.id) as never) ?? null,
      nextVersionNo: async () => versions.length + 1,
      uploadVersionFiles: async (_b, _a, n, fs) => fs.map(f => ({ name: f.name, path: BID + '/' + AID + '/v' + n + '/' + f.name, bytes: f.bytes.length, sha256: 'a'.repeat(64), mime: f.mime })),
      insertVersion: async (row) => { versions.push({ ...row, id: 'v-' + row.version_no }); return 'v-' + row.version_no },
      updateHead: async (_b, _a, patch) => { heads[AID] = { ...heads[AID], ...patch } },
    },
    ...over,
  }
  return { deps, heads, versions }
}

describe('dedicated pipeline — through the engine', () => {
  it('a mini-app: one cheap-tier draft, a page, a version with restorable source; status names the dropped formula', async () => {
    const { deps, heads, versions } = fakeDeps(TIP_APP)
    const o = await createArtifact({ businessId: BID, userId: null, conversationId: null, request: 'make me a tip split calculator', kind: 'mini_app', layout: 'tool_app', title: 'Tool' }, deps)
    expect(deps.draftDedicated).toHaveBeenCalledTimes(1)
    expect((deps.draftDedicated as ReturnType<typeof vi.fn>).mock.calls[0]![0].layout).toBe('tool_app')
    expect(o.status).toBe('partial'); expect(o.statusNote).toMatch(/Broken/)
    expect(heads[AID]).toMatchObject({ kind_detail: 'tool_app', output_kind: 'mini_app', data_snapshot: expect.objectContaining({ engine: 'tool_app', kv: { entries: [] }, kv_rev: 0 }) })
    expect(dedicatedFromSource(versions[0]!.source_text as string)).toMatchObject({ kind: 'tool_app', data: { title: 'Tip split' } })
    expect(deps.renderInProcess).not.toHaveBeenCalled() // interactive: no screenshot of model-designed UI
  })
  it('a change keeps the saved entries and uses the cheap writer again', async () => {
    const { deps, heads } = fakeDeps(TIP_APP)
    await createArtifact({ businessId: BID, userId: null, conversationId: null, request: 'tip split', kind: 'mini_app', layout: 'tool_app', title: 'Tool' }, deps)
    heads[AID] = { ...heads[AID], data_snapshot: { ...(heads[AID]!.data_snapshot as object), kv: { entries: [{ key: 'log:aaaa', value: { tips: 120 }, at: 't' }] }, kv_rev: 3 } }
    const r = await editArtifact({ businessId: BID, userId: null, artifactId: AID, instruction: 'add a column for who counted it' }, deps)
    expect(r.ok && r.outcome.versionNo).toBe(2)
    expect((deps.draftDedicated as ReturnType<typeof vi.fn>).mock.calls[1]![0]).toMatchObject({ instruction: 'add a column for who counted it', prior: expect.objectContaining({ title: 'Tip split' }) })
    expect(heads[AID]!.data_snapshot).toMatchObject({ kv: { entries: [{ key: 'log:aaaa' }] }, kv_rev: 3 })
  })
  it('a board from the model, printable; refresh re-renders it with no model call', async () => {
    const { deps, heads } = fakeDeps({ title: 'Xmas', columns: [{ title: 'Mon' }], notes: [{ column: 'Mon', text: 'Takings were {{fig:takings_last_7d}}' }] })
    const o = await createArtifact({ businessId: BID, userId: null, conversationId: null, request: 'make a plan board for xmas', kind: 'other', layout: 'board', title: 'Plan board' }, deps)
    expect(o.status).toBe('ready'); expect(o.formats).toEqual(expect.arrayContaining(['html', 'pdf', 'png']))
    expect(o.html).toContain('A$4,446.90 (Takings — last 7 days)')
    expect(heads[AID]!.data_snapshot).toMatchObject({ engine: 'board', rev: 1 })
    const r = await refreshArtifact({ businessId: BID, userId: null, artifactId: AID }, deps)
    expect(r.ok).toBe(true)
    expect(deps.draftDedicated).toHaveBeenCalledTimes(1)
    expect(heads[AID]!.data_snapshot).toMatchObject({ rev: 2 })
  })
  it('live numbers: no model call; unknown named in the status', async () => {
    const { deps, heads } = fakeDeps(null)
    const o = await createArtifact({ businessId: BID, userId: null, conversationId: null, request: 'make me a live dashboard of sales and labour', kind: 'chart', layout: 'live_numbers', title: 'Live' }, deps)
    expect(deps.draftDedicated).not.toHaveBeenCalled()
    expect(o.status).toBe('partial'); expect(o.statusNote).toMatch(/Labour cost — last 7 days/)
    expect(o.html).toContain('A$758.00'); expect(o.html).not.toContain('A$0.00')
    expect(heads[AID]!.data_snapshot).toMatchObject({ engine: 'live_numbers', tiles: expect.arrayContaining(['takings_today', 'labour_cost_7d']) })
  })
  it('a model failure is recorded as failed with a plain note, never ready', async () => {
    const { deps, heads } = fakeDeps(null)
    const o = await createArtifact({ businessId: BID, userId: null, conversationId: null, request: 'waste log', kind: 'mini_app', layout: 'tool_app', title: 'Tool' }, deps)
    expect(o.status).toBe('failed'); expect(heads[AID]!.status).toBe('failed')
  })
  it('dedicatedStatus: unusable → unable with a note; clean → ready', () => {
    expect(dedicatedStatus({ error: null, usable: false, issues: [], gaps: [], what: 'tool' })).toMatchObject({ status: 'unable' })
    expect(dedicatedStatus({ error: null, usable: true, issues: [], gaps: [], what: 'tool' })).toEqual({ status: 'ready', note: null })
    expect(dedicatedFromSource(dedicatedSource('board', 't', { a: 1 }, '# t'))).toEqual({ kind: 'board', data: { a: 1 } })
  })
})
