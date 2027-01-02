// PARITY-7/8 — the DEDICATED pipelines: plan board (P3), live numbers (P4), AI mini-app (P5).
//
// They share everything with the BRAIN-8 engine that matters — the artifact head + versions (one
// artifact model, one history, one share/download path), the data ledger (every figure from the
// canonical helpers, recorded in aria_evidence_ledger), the brand kit, the scrub of model text — and
// differ only in what the model writes (a board, or a mini-app spec — never code) and how it is drawn.
//
//   board        cheap-tier model drafts columns + notes → normaliseBoard (scrubbed) → static page;
//                the owner edits it on /dashboard/aria/boards/<id> (rev-checked saves)
//   live_numbers NO model: tiles picked by code from the ledger; the page re-reads the figures on
//                every open (/api/aria/live/<id>)
//   tool_app     cheap-tier model writes a declarative spec (fields, formulas, rules, log) →
//                normaliseToolApp (every formula parsed and checked) → fixed runtime page; saved data
//                through /api/aria/mini-apps/<id>/kv. Reruns ("Change this") also use the cheap tier.

import { callModel } from '@/lib/ai/gateway'
import type { ArtifactCheckIssue, ArtifactKind, ArtifactLayout, ArtifactLedger, ArtifactStatus } from './types'
import { FORMAT_MIME } from './types'
import { buildArtifactLedger, ledgerCatalogue, persistArtifactLedger } from './data-ledger'
import { formatFigure, todayAu, esc } from './design/format'
import { resolvePalette, type Palette } from './design/tokens'
import { applyBrandKit, loadBrandKit, type BrandKit } from './design/brand-kit'
import { normaliseBoard, boardHtml, boardSource, boardFromSource, type Board } from './board/board'
import { liveTiles, pickTiles, toolNamesFromTurn, cleanTileKeys, type LiveTile } from './live/live'
import { normaliseToolApp, isUsableApp, type ToolAppSpec } from './mini-app/spec'
import { toolAppHtml } from './mini-app/runtime'
import { kvFromSnapshot } from './mini-app/kv'
import { buildDecision, decisionCatalogue } from './mini-app/decision-writer'
import { addDecisionFacts, readDecisionSource } from './mini-app/decision-facts'
import { startingAnswer } from './mini-app/decision'
import { buildDecisionXlsx } from './mini-app/decision-xlsx'
import { SOURCE_NAMES } from './live/live'
import {
  createHead, readHead, readVersion, nextVersionNo, uploadVersionFiles, insertVersion, updateHead,
  type VersionFile,
} from './store'
import type { ArtifactOutcome, EngineDeps } from './engine'

export type DedicatedKind = 'board' | 'live_numbers' | 'tool_app'

export const DEDICATED_OUTPUT_KIND: Record<DedicatedKind, ArtifactKind> = { board: 'other', live_numbers: 'chart', tool_app: 'mini_app' }

/* ── the model call (cheap tier) ──────────────────────────────────────────────────────────────── */

const BOARD_SYSTEM = `You draft a PLAN BOARD for an Australian small business owner (café, restaurant, retail or liquor): columns of short sticky notes the owner will move and edit.
Return ONLY JSON: {"title": "…", "columns": [{"title": "…"}], "notes": [{"column": "<a column title>", "text": "…", "color": "yellow|green|pink|blue|grey"}], "arrows": [{"from": <note index>, "to": <note index>, "label": "…"?}], "gaps": ["…"]}
Shape: 3–6 columns that fit the request (days of a week, phases of a launch, or To do / Doing / Done), 6–24 notes, each ONE concrete action or decision in under 120 characters, plain Australian English. Arrows only where one note must happen before another (at most 8).
How numbers work on this board: the DATA LEDGER below holds the business's verified figures. Write {{fig:key}} and the board prints that figure's value and name. Those are the only numbers anyone can check, so any dollar amount or percentage you type yourself is printed as "unknown". Times, dates and counts of things ("2 extra staff") are fine.
Dietary or allergen suitability cannot be verified from here, so it is removed from notes; leave it to the owner.
If something the owner would need is not in the ledger, add it to "gaps".`

const APP_SYSTEM = `You design a small TOOL (a mini-app) for an Australian small business owner: a calculator, a check sheet or a log. You do not write code. You return a JSON SPEC; fixed, tested code draws it on the owner's phone and saves entries.
Return ONLY JSON:
{"title": "…", "purpose": "one sentence",
 "fields": [{"key": "snake_case", "label": "…", "type": "number|money|temperature|text|select|date|time|checkbox|product|staff", "options": ["…"] (select only), "required": true|false, "min": n?, "max": n?, "help": "…"?}],
 "groups": [{"key": "staff", "label": "Staff on shift", "fields": [ …fields… ], "outputs": [ …row outputs… ], "min_rows": 2}],
 "outputs": [{"key": "snake_case", "label": "…", "formula": "…", "unit": "AUD|number|percent|hours|temperature|text", "dp": 2}],
 "rules": [{"when": "<formula that is true when the warning applies>", "message": "…", "tone": "warn|bad|good"}],
 "log": {"enabled": true|false, "entry_label": "Save check", "columns": ["field or output keys to save"], "summaries": [{"label": "…", "agg": "count|sum|avg|min|max", "key": "…", "unit": "…"}]},
 "gaps": ["what the tool cannot do honestly"]}
Formulas: numbers, field keys, + - * / % ( ), < <= > >= == !=, && || !, if(cond, a, b), round(x, dp), floor, ceil, abs, min(a, b…), max(…). Over a group: sum(staff.hours), avg(group.field), count(staff). A row output inside a group can use that row's own fields by name and the top-level fields. price(product_key) is the price of the product chosen in a "product" field, read from the owner's product list.
Facts to design with: the owner's prices exist only in their product list — use a "product" field and price(); a price or rate you type into a label is printed as "unknown". Australian food safety (Standard 3.2.2): cold food at 5 °C or below; hot food held at 60 °C or above; frozen food stays frozen (−15 °C or colder is the usual check). Allergen or dietary suitability cannot be verified from here, so do not add fields or rules claiming it.
Use "log" for anything recorded over time (temperatures, waste, deliveries, cleaning). Keep it to what the request needs: 2–8 fields.`

export async function draftDedicatedWithModel(p: { businessId: string; layout: 'board' | 'tool_app'; request: string; catalogue: string; prior?: Record<string, unknown> | null; instruction?: string | null }): Promise<{ data: Record<string, unknown> | null; error: string | null; cost_cents: number }> {
  const parts = ['OWNER REQUEST: ' + p.request]
  if (p.layout === 'board') parts.push('', 'DATA LEDGER', p.catalogue)
  else parts.push('', 'PRODUCT CATEGORIES AND FIGURES AVAILABLE', p.catalogue.slice(0, 4000))
  if (p.prior) parts.push('', 'CURRENT VERSION (change only what the owner asks):', JSON.stringify(p.prior).slice(0, 12000))
  if (p.instruction) parts.push('', 'OWNER\'S CHANGE REQUEST: ' + p.instruction)
  const res = await callModel<Record<string, unknown>>({
    businessId: p.businessId, agentKey: p.layout === 'board' ? 'artifact_board' : 'artifact_mini_app', role: 'document', model: 'haiku',
    systemPrompt: p.layout === 'board' ? BOARD_SYSTEM : APP_SYSTEM, userPrompt: parts.join('\n'), maxTokens: 3000, timeoutMs: 60_000,
    requestSummary: 'artifact/' + p.layout + (p.instruction ? '/edit' : ''),
  }, {})
  if (!res.ok) return { data: null, error: res.error_message ?? 'the model did not answer', cost_cents: res.cost_cents }
  if (res.outcome === 'truncated_mid_structure') return { data: null, error: 'the model ran out of room before finishing', cost_cents: res.cost_cents }
  const d = res.data
  return d && typeof d === 'object' && Object.keys(d).length ? { data: d, error: null, cost_cents: res.cost_cents } : { data: null, error: 'the model returned nothing usable', cost_cents: res.cost_cents }
}

/* ── pure helpers ─────────────────────────────────────────────────────────────────────────────── */

/** An honest status from what happened. Pure (tested). */
export function dedicatedStatus(p: { error: string | null; usable: boolean; issues: ArtifactCheckIssue[]; gaps: string[]; what: string }): { status: ArtifactStatus; note: string | null } {
  if (p.error) return { status: 'failed', note: 'Aria could not make this ' + p.what + ': ' + p.error + '. Nothing was produced.' }
  if (!p.usable) return { status: 'unable', note: 'Aria could not make a working ' + p.what + ' from that request' + (p.gaps.length ? ' (' + p.gaps.slice(0, 2).join('; ') + ')' : '') + '. Try describing what you want to record or work out.' }
  const notes: string[] = []
  const n = (code: ArtifactCheckIssue['code']) => p.issues.filter(i => i.code === code)
  if (n('unverified_figure').length) notes.push(n('unverified_figure').length + ' typed figure' + (n('unverified_figure').length > 1 ? 's' : '') + ' that could not be checked against your records became "unknown"')
  if (n('unknown_figure').length) notes.push('not recorded yet, so shown as "unknown": ' + [...new Set(n('unknown_figure').map(i => i.detail.replace(/ is unknown.*$/, '')))].slice(0, 4).join(', '))
  if (n('unknown_key').length) notes.push(n('unknown_key').length + ' reference' + (n('unknown_key').length > 1 ? 's' : '') + ' to a figure that does not exist became "unknown"')
  if (n('allergen_claim').length) notes.push('dietary/allergen wording was removed')
  if (p.gaps.length) notes.push('not included: ' + p.gaps.slice(0, 3).join('; '))
  if (!notes.length) return { status: 'ready', note: null }
  const s = notes.join('; ')
  return { status: 'partial', note: (s.charAt(0).toUpperCase() + s.slice(1) + '.').slice(0, 1500) }
}

/** Static page of live tiles (preview / print). The live page re-reads them on every open. */
export function liveHtml(title: string, tiles: LiveTile[], p: Palette, businessName: string | null, dateText: string): string {
  return '<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><style>'
    + `@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box;margin:0;padding:0}body{background:${p.paper};color:${p.ink};font:14px/1.45 ${p.bodyFont};padding:18px}
.mast{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:${p.muted};display:flex;justify-content:space-between;margin-bottom:8px}
h1{font-family:${p.displayFont};font-style:italic;font-weight:600;color:${p.primary};font-size:30px;margin-bottom:14px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}.t{background:${p.surface};border-radius:14px;padding:14px 16px;border-top:3px solid ${p.accent}}
.l{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:${p.muted}}.v{font-family:${p.displayFont};font-style:italic;font-weight:600;font-size:30px;color:${p.primary};margin:4px 0}.v.u{color:${p.warn};font-size:20px}
.s{font-size:11px;color:${p.muted}}.foot{margin-top:16px;font-size:11px;color:${p.muted}}`
    + '</style></head><body><div class="mast"><span>' + esc(businessName ?? '') + ' · Live numbers</span><span>As of ' + esc(dateText) + '</span></div><h1>' + esc(title) + '</h1><div class="tiles">'
    + tiles.map(t => '<div class="t"><div class="l">' + esc(t.label) + '</div><div class="v' + (t.unknown ? ' u' : '') + '">' + esc(t.display) + '</div><div class="s">Source: ' + esc(t.source.name) + '</div></div>').join('')
    + '</div><div class="foot">Every figure comes from your own records and is re-read each time this is opened. "unknown" means it is not recorded yet.</div></body></html>'
}

/** Products for a mini-app's product field: name → pos_products.price (null = not set). First name wins. */
export function appProducts(ledger: ArtifactLedger): { id: string; name: string; price: number | null }[] {
  const seen = new Set<string>()
  const out: { id: string; name: string; price: number | null }[] = []
  for (const r of ledger.tables.price_list?.rows ?? []) {
    const name = String(r.product ?? '').trim()
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    out.push({ id: name, name, price: typeof r.price === 'number' && Number.isFinite(r.price) ? r.price : null })
  }
  return out
}

/** Version source for a dedicated artifact: readable markdown + the exact JSON (restorable). */
export function dedicatedSource(kind: DedicatedKind, title: string, data: unknown, markdown: string): string {
  return '<!-- aria:' + kind + ' -->\n' + markdown + '\n```json\n' + JSON.stringify(data) + '\n```\n'
}
export function dedicatedFromSource(src: string | null | undefined): { kind: DedicatedKind; data: Record<string, unknown> } | null {
  const k = /^<!-- aria:(board|live_numbers|tool_app) -->/.exec(String(src ?? ''))
  const m = /```json\n([\s\S]*?)\n```\s*$/.exec(String(src ?? ''))
  if (!k || !m) return null
  try { return { kind: k[1] as DedicatedKind, data: JSON.parse(m[1]!) as Record<string, unknown> } } catch { return null }
}

function appMarkdown(a: ToolAppSpec): string {
  return ['# ' + a.title, '', a.purpose, '', '## Fields', ...a.fields.map(f => '- ' + f.label + ' (' + f.type + ')'),
    ...(a.outputs.length ? ['', '## Works out', ...a.outputs.map(o => '- ' + o.label + ' = `' + o.formula + '`')] : []),
    ...(a.rules.length ? ['', '## Warnings', ...a.rules.map(r => '- when `' + r.when + '`: ' + r.message)] : []),
    ...(a.log.enabled ? ['', '## Saves', 'Each "' + a.log.entry_label + '" saves: ' + a.log.columns.join(', ')] : [])].join('\n')
}

function decisionMarkdown(a: ToolAppSpec): string {
  const d = a.decision!
  return ['# ' + a.title, '', a.purpose, '', 'Question: ' + d.question, '', '## Inputs', ...a.fields.map(f => '- ' + f.label + ' (' + (f.source ? 'from ' + f.source.name : f.start === undefined ? 'you fill this in' : 'what-if') + ')'),
    '', '## Works out', ...a.outputs.map(o => '- ' + o.label + ' = `' + o.formula + '`'),
    '', '## Answers', ...d.verdict.map(r => '- ' + (r.when === '1' ? 'otherwise' : 'when `' + r.when + '`') + ': ' + r.answer)].join('\n')
}

/* ── the pipeline ─────────────────────────────────────────────────────────────────────────────── */

export interface DedicatedRun {
  businessId: string
  userId: string | null
  conversationId: string | null
  request: string
  layout: DedicatedKind
  /** SIM-1 — a tool_app that answers a decision question (a stored one says so itself). */
  decision?: boolean
  /** The data of the version being changed (board / app spec / {tiles}). */
  prior?: Record<string, unknown> | null
  instruction?: string | null
  /** Restore / refresh: use `prior` as-is (no model call). */
  keep?: boolean
  parentVersionId?: string | null
  createdBy: 'aria' | 'owner'
}

export async function runDedicated(artifactId: string, input: DedicatedRun, deps: EngineDeps): Promise<ArtifactOutcome> {
  const S = { createHead, readHead, readVersion, nextVersionNo, uploadVersionFiles, insertVersion, updateHead, ...(deps.store ?? {}) }
  const spend = { cost_cents: 0, calls: 0, sandbox_usd: 0 }
  const issues: ArtifactCheckIssue[] = []
  const built = await buildArtifactLedger(input.businessId, { businessName: deps.businessName ?? null, conversationId: input.conversationId, sources: deps.ledgerSources, now: deps.now?.() })
  const ledger = built.ledger
  let brand: BrandKit | null = null
  try { brand = await (deps.loadBrandKit ?? loadBrandKit)(input.businessId) } catch (e) { console.error('[artifacts/dedicated] brand kit:', (e as Error).message) }
  const palette = applyBrandKit(resolvePalette({ palette: 'aria' }).palette, brand).palette
  const bizName = brand?.name ?? ledger.business_name
  const dateText = todayAu(deps.tz ?? ledger.tz ?? undefined, deps.now?.())
  const what = input.layout === 'board' ? 'plan board' : input.layout === 'tool_app' ? 'tool' : 'live dashboard'

  let error: string | null = null
  let usable = true
  let gaps: string[] = []
  let html: string | null = null
  let title = 'Untitled'
  let data: Record<string, unknown> | null = null
  let markdown = ''
  let printable = false
  let sheet: Buffer | null = null
  const extra: Record<string, unknown> = {}

  if (input.layout === 'live_numbers') {
    const keys = input.keep && input.prior ? cleanTileKeys(input.prior.tiles) : pickTiles((input.instruction ?? '') + ' ' + input.request, Object.keys(ledger.figures))
    const tiles = liveTiles(ledger, keys, toolNamesFromTurn(built.turn))
    title = typeof input.prior?.title === 'string' && input.keep ? input.prior.title : /\b(staff|labour|wages)\b/i.test(input.request) ? 'Labour, live' : /\bstock\b/i.test(input.request) ? 'Stock, live' : 'Your numbers, live'
    for (const t of tiles) if (t.unknown) issues.push({ code: 'unknown_figure', detail: t.label + ' is unknown (no verified figure)' })
    usable = tiles.length > 0
    data = { title, tiles: keys }
    html = liveHtml(title, tiles, palette, bizName, dateText)
    markdown = '# ' + title + '\n\n' + tiles.map(t => '- ' + t.label + ': ' + t.display + ' — ' + t.source.name).join('\n')
    extra.tiles = keys
    printable = true
  } else if (input.layout === 'tool_app' && (input.decision || (input.prior as ToolAppSpec | null | undefined)?.decision)) {
    // SIM-1 — a decision tool: more ledger (the products being asked about), then draft → self-check → page.
    const prior = (input.prior ?? null) as ToolAppSpec | null
    const ask = [input.request, prior?.decision ? prior.title : '', input.keep ? '' : input.instruction ?? ''].join(' ')
    let src: Awaited<ReturnType<typeof readDecisionSource>> | null = null
    try { src = await (deps.ledgerSources ? deps.ledgerSources.decision?.() ?? null : readDecisionSource(input.businessId, ask)) }
    catch (e) { console.error('[artifacts/dedicated] decision facts:', (e as Error).message); ledger.unknown.push('product costs, sales and stock could not be read') ; gaps.push('your product costs, sales and stock could not be read just now, so those boxes start blank') }
    const first = addDecisionFacts(ledger, built.turn, ask, src, (prior?.fields ?? []).map(f => f.from).filter((k): k is string => !!k))
    const names = toolNamesFromTurn(built.turn)
    const b = await buildDecision({
      businessId: input.businessId, request: input.request, catalogue: decisionCatalogue(ledger, formatFigure, first), ledger,
      sourceName: id => { const tool = names[id] ?? id.replace(/:\d+$/, ''); return SOURCE_NAMES[tool] ?? tool },
      prior: prior?.decision ? prior : null, instruction: input.instruction ?? null, keep: input.keep,
    }, deps.draftDecision)
    spend.cost_cents += b.cost_cents; spend.calls += b.calls
    error = b.error; issues.push(...b.issues)
    if (b.app) {
      const app = b.app
      title = app.title
      data = app as unknown as Record<string, unknown>
      html = toolAppHtml(app, { businessName: bizName, palette, products: [], productsAsOf: null })
      markdown = decisionMarkdown(app)
      gaps = [...gaps, ...app.gaps]
      extra.app = app
      extra.decision = { question: app.decision!.question, checked_at_points: b.check?.probes ?? 0, rounds: b.rounds.length, start: startingAnswer(app) }
      try { sheet = await buildDecisionXlsx(app, { businessName: bizName, dateText, primaryHex: palette.primary, onPrimaryHex: palette.onPrimary }) }
      catch (e) { console.error('[artifacts/dedicated] spreadsheet:', (e as Error).message); gaps.push('the spreadsheet could not be made') }
    }
  } else {
    let raw: Record<string, unknown> | null = null
    if (input.keep && input.prior) raw = input.prior
    else {
      const catalogue = ledgerCatalogue(ledger, formatFigure)
      const d = await (deps.draftDedicated ?? draftDedicatedWithModel)({ businessId: input.businessId, layout: input.layout, request: input.request, catalogue, prior: input.prior ?? null, instruction: input.instruction ?? null })
      spend.cost_cents += d.cost_cents ?? 0; spend.calls += 1
      raw = d.data; error = d.error
    }
    if (raw && !error) {
      if (input.layout === 'board') {
        const fromModel = !input.keep
        const board: Board = normaliseBoard(raw, 'Plan', { fromModel, ledger, issues })
        gaps = fromModel && Array.isArray(raw.gaps) ? (raw.gaps as unknown[]).filter((g): g is string => typeof g === 'string').map(g => g.slice(0, 200)).slice(0, 5) : []
        usable = board.notes.length > 0 || !!input.keep // an owner's blank board is a valid board
        title = board.title
        data = board as unknown as Record<string, unknown>
        html = boardHtml(board, palette, bizName, dateText)
        markdown = boardSource(board)
        extra.board = board; extra.rev = 1
        printable = true
      } else {
        const app = normaliseToolApp(raw, 'Tool', input.keep ? [] : issues)
        gaps = app.gaps
        usable = isUsableApp(app)
        title = app.title
        data = app as unknown as Record<string, unknown>
        const products = appProducts(ledger)
        html = toolAppHtml(app, { businessName: bizName, palette, products, productsAsOf: ledger.tables.price_list?.as_of ?? null })
        markdown = appMarkdown(app)
        extra.app = app
        extra.products_as_of = ledger.tables.price_list?.as_of ?? null
      }
    }
  }

  const decided = dedicatedStatus({ error, usable, issues, gaps, what })
  let status = decided.status
  let note = decided.note

  const files: VersionFile[] = []
  if (html && usable) files.push({ name: 'artifact.html', bytes: Buffer.from(html, 'utf8'), mime: FORMAT_MIME.html })
  if (sheet) files.push({ name: 'artifact.xlsx', bytes: sheet, mime: FORMAT_MIME.xlsx })
  if (html && usable && printable) {
    try {
      const r = await (deps.renderInProcess ?? (async (h: string) => {
        const { renderHtmlInProcess } = await import('@/lib/aria/deliverable-pdf')
        return renderHtmlInProcess(h, { preferCSSPageSize: true, javaScriptEnabled: false, png: true, viewport: { width: 1123, height: 794 }, margin: { top: '0', bottom: '0', left: '0', right: '0' }, pngMaxHeight: 3000 })
      }))(html, 'dashboard', { width: 1123, height: 794 })
      files.push({ name: 'artifact.pdf', bytes: r.pdf, mime: FORMAT_MIME.pdf })
      if (r.png) files.push({ name: 'artifact.png', bytes: r.png, mime: FORMAT_MIME.png })
    } catch (e) { console.error('[artifacts/dedicated] print:', (e as Error).message) }
  }
  files.push({ name: 'ledger.json', bytes: Buffer.from(JSON.stringify(ledger), 'utf8'), mime: 'application/json' })

  const persisted = await (deps.persistLedger ?? persistArtifactLedger)(built, input.businessId, input.conversationId)
  const evidenceTurnId = persisted === 'stored' ? built.turnId : null
  const versionNo = await S.nextVersionNo(input.businessId, artifactId)
  let stored: Awaited<ReturnType<typeof uploadVersionFiles>> = []
  try { stored = await S.uploadVersionFiles(input.businessId, artifactId, versionNo, files) }
  catch (e) { if (status === 'ready' || status === 'partial') { status = 'partial'; note = ((note ? note + ' ' : '') + 'The files could not be saved: ' + (e as Error).message.slice(0, 160)).slice(0, 1500) } }
  const formats = stored.map(f => f.name.replace(/^artifact\./, '')).filter(f => ['pdf', 'png', 'html', 'xlsx'].includes(f)) as ArtifactOutcome['formats']
  const sourceText = data ? dedicatedSource(input.layout, title, data, markdown) : null
  if (!sourceText && (status === 'ready' || status === 'partial')) { status = 'failed'; note = 'Nothing could be saved.' }
  const main = stored.find(f => f.name === 'artifact.pdf') ?? stored.find(f => f.name === 'artifact.html') ?? null

  const versionId = await S.insertVersion({
    business_id: input.businessId, artifact_id: artifactId, version_no: versionNo, parent_version_id: input.parentVersionId ?? null,
    status, status_note: note, source_kind: 'markdown', source_text: sourceText && Buffer.byteLength(sourceText) <= 1_048_576 ? sourceText : null, source_storage_path: null,
    render_path: main?.path ?? null, render_mime: main?.mime ?? null, render_bytes: main?.bytes ?? null, render_sha256: main?.sha256 ?? null,
    evidence_turn_id: evidenceTurnId, edit_instruction: input.instruction ?? null, created_by: input.createdBy, created_by_user: input.userId,
  })

  if (!(input.createdBy === 'owner' && status === 'failed')) {
    // A mini-app's saved entries and a board's save counter live on the head; a new version keeps them.
    const cur = await S.readHead(input.businessId, artifactId)
    const prevSnap = (cur?.data_snapshot ?? {}) as Record<string, unknown>
    const keep: Record<string, unknown> = {}
    if (input.layout === 'tool_app') { const kv = kvFromSnapshot(prevSnap); keep.kv = { entries: kv.entries }; keep.kv_rev = kv.rev }
    if (input.layout === 'board') keep.rev = Number(prevSnap.rev ?? 0) + 1
    await S.updateHead(input.businessId, artifactId, {
      status, status_note: note, title, output_kind: DEDICATED_OUTPUT_KIND[input.layout], kind_detail: input.layout,
      current_version_id: versionId, render_html: html, error_message: status === 'failed' ? (note ?? 'failed').slice(0, 500) : null,
      data_snapshot: { engine: input.layout, layout: input.layout, version_no: versionNo, formats, evidence_turn_id: evidenceTurnId, unknown: ledger.unknown, issues: issues.slice(0, 30), ...extra, ...keep },
    })
  }
  return { artifactId, versionId, versionNo, status, statusNote: note, title, kind: DEDICATED_OUTPUT_KIND[input.layout], formats, html, lookRounds: 0, renderedBy: html ? 'in_process' : 'none', spend, issues }
}

/** The data of a version, for edit / restore. */
export async function dedicatedVersionData(businessId: string, artifactId: string, versionId: string | null, deps: EngineDeps): Promise<{ kind: DedicatedKind; data: Record<string, unknown>; versionId: string; versionNo: number } | null> {
  const S = { readVersion, ...(deps.store ?? {}) }
  if (!versionId) return null
  const v = await S.readVersion(businessId, artifactId, { id: versionId })
  if (!v) return null
  // readVersion's columns include source_text (see store.ts VERSION_COLS).
  const parsed = dedicatedFromSource((v as unknown as { source_text?: string | null }).source_text)
  return parsed ? { ...parsed, versionId: v.id, versionNo: v.version_no } : null
}

export { boardFromSource }
export type { ArtifactLayout }
