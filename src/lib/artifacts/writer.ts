// BRAIN-8 — the model calls: the spec writer (Sonnet), the look-and-fix critic (cheap tier, vision)
// and, ONLY when the sealed sandbox is on, the free-form page designer. All through callModel()
// (src/lib/ai/gateway.ts) — logged to aria_ai_calls, failover and 5.5 request rules included.
//
// RULE 19 — the prompts state the FACTS that make a typed number wrong (the page prints the ledger's
// value at each reference; nothing else can be checked; typed figures are replaced with "unknown"),
// rather than a bare prohibition.

import { callModel } from '@/lib/ai/gateway'
import type { ArtifactKind, ArtifactLayout, ArtifactSpec } from './types'
import { ARTIFACT_SIZE_KEYS, SPEC_LAYOUTS } from './types'
import { normaliseSpec } from './spec'
import { applyPatch, FONTS, pageSize, readPatch, type DesignPatch } from './design/free'
import { callDesigner } from '@/lib/aria/providers/openrouter'
import { parseLLMJsonOr } from '@/lib/ai-json'
import type { BrandKit } from './design/brand-kit'

export interface ModelSpend { cost_cents: number; calls: number }

const SPEC_SCHEMA = `{
  "kind": "document|pdf|slides|spreadsheet|chart|mini_app|image|menu|other",
  "layout": "${SPEC_LAYOUTS.join('|')}",
  "size": "${ARTIFACT_SIZE_KEYS.join('|')}?"   (poster, menu and reel only — the print/platform canvas; omit for the default)
  "title": "string", "subtitle": "string?", "audience": "string?",
  "theme": { "palette": "aria|warm|mono|bold|pastel|retro|night", "accent": "#RRGGBB?", "density": "airy|balanced|compact", "headline_scale": "normal|large|xl" },
  "blocks": [ one of:
    {"type":"heading","text":"…","level":1|2|3}
    {"type":"paragraph","text":"… {{fig:key}} …"}
    {"type":"bullets","items":["…"]}
    {"type":"kpis","figures":["figure_key", …]}            (2–4 keys)
    {"type":"table","table":"table_key","columns":["col",…]?,"limit":20,"title":"…"?}
    {"type":"chart","chart":"bar|line|pie","title":"…","table":"table_key","x":"col","y":"col"}  or  {"type":"chart","chart":"bar","figures":["k1","k2"]}
    {"type":"callout","text":"…","tone":"info|good|warn"}
    {"type":"menu_section","title":"Coffee","table":"price_list","category":"<a category from the catalogue>","note":"…"?}
    {"type":"quote","text":"…","by":"…"?}  {"type":"divider"}  {"type":"signature","name":"…","role":"…"}
  ],
  "slides": [ {"title":"…","subtitle":"…"?,"blocks":[…max 4 blocks…],"notes":"speaker notes"?} ]   (layout "deck" only; 5–10 slides)
  "gaps": ["what could not be included honestly, in plain words"],
  "blocked": null | {"status":"needs_input"|"unable","reason":"what is missing, in one plain sentence"}
}`

const SYSTEM = `You are Aria's document designer for an Australian small business (café, restaurant, retail or liquor). You write a JSON SPEC; code renders it into a polished PDF, Word, PowerPoint and Excel file in the house style.

How the page gets its numbers: the DATA LEDGER below holds every verified figure and table for this business. Wherever you write {{fig:key}} the page prints that figure's exact value, formatted (A$1,234.50, 12.5%, dd/mm/yyyy). kpis, chart, table and menu_section blocks print ledger values the same way. Those are the only numbers anyone can check, so the page treats every number you type yourself — a dollar amount or a percentage — as unchecked and prints the word "unknown" in its place. Plain numbers that are not business figures (a year, an opening hour, "3 steps") are fine.

A figure listed as UNKNOWN has no verified value. Say plainly that it is not recorded yet and add it to "gaps"; the page prints "unknown" for it.

Prices on a menu or price list come from the price_list table (the owner's own products). Allergen and dietary information exists only in that table's allergens column, which the page prints itself; anything you write about dietary suitability cannot be verified and is removed, so leave it to the column.

If the request cannot be done honestly with this ledger (e.g. it needs data the business has never recorded), still produce the best spec you can from what exists and list the gaps; set "blocked" only when nothing useful can be made, or when you need one specific answer from the owner first.

Design: commit to a clear direction. Strong hierarchy — one idea per section, short paragraphs (2–4 sentences), meaningful headings that say the finding ("Saturday carries the week"), KPIs for the 2–4 numbers that matter, a chart where a trend or comparison is the point, tables only for detail. Default palette "aria" (forest green and sage, Fraunces italic headlines) unless the owner asks for a look; then pick the nearest palette and optionally an accent hex. Plain Australian English. No filler, no hype.

Layouts: report (multi-page document), one_pager, letter (formal letter or SOP), deck (slides — fill "slides"), menu (menu_section per category), poster (flyer/sign: short headline, few words), invoice (statement-style), dashboard (KPIs + charts, landscape), mini_app (interactive page: tables become searchable/sortable), reel (a 15-second animated promo for Instagram/Facebook: each block becomes one scene — keep 3–6 blocks: a heading, 1–2 kpis blocks or a menu_section, a short paragraph or callout; the business name and logo close it).

Signage and social: a poster with "size" a_frame (A-frame board), table_talker (counter/table tent), a4/a3 (wall poster), ig_post / ig_square / ig_story / fb_post (social image). The owner's brand kit (logo, colours, font) is applied by code — do not choose a palette unless the owner asks for a different look.

Return ONLY the JSON object, no prose, no code fences. Schema:
${SPEC_SCHEMA}`

export async function writeSpec(p: {
  businessId: string
  request: string
  kind: ArtifactKind
  layout: ArtifactLayout
  catalogue: string
  prior?: ArtifactSpec | null
  editInstruction?: string | null
  critique?: string[] | null
}, spend: ModelSpend): Promise<{ spec: ArtifactSpec | null; error: string | null }> {
  const parts = [
    'OWNER REQUEST: ' + p.request,
    'SUGGESTED KIND: ' + p.kind + ' · SUGGESTED LAYOUT: ' + p.layout,
    '', 'DATA LEDGER', p.catalogue,
  ]
  if (p.prior) parts.push('', 'CURRENT SPEC (edit this; keep everything the owner did not ask to change):', JSON.stringify(p.prior))
  if (p.editInstruction) parts.push('', 'OWNER\'S CHANGE REQUEST: ' + p.editInstruction)
  if (p.critique && p.critique.length) parts.push('', 'A REVIEWER LOOKED AT THE RENDERED PAGE AND FOUND THESE LAYOUT PROBLEMS — fix them in the spec (shorter text, fewer blocks per slide, different layout/density, split a table):', ...p.critique.map(c => '- ' + c))
  // DESIGN-ROUTER-1 — Haiku 5.5 plans (it thinks first, so it has more room); Sonnet when its plan is no use.
  const plan = (model: 'mind' | 'sonnet') => callModel<Record<string, unknown>>({
    businessId: p.businessId, agentKey: 'artifact_writer', role: 'document', model,
    systemPrompt: SYSTEM, userPrompt: parts.join('\n'), maxTokens: model === 'mind' ? 14_000 : 6000, timeoutMs: model === 'mind' ? 45_000 : 90_000,
    requestSummary: 'artifact/spec' + (p.editInstruction ? '/edit' : p.critique ? '/fix' : ''),
  }, {})
  let res = await plan('mind')
  spend.cost_cents += res.cost_cents; spend.calls += 1
  if (!res.ok || res.outcome === 'truncated_mid_structure' || !res.data || !Object.keys(res.data).length) { res = await plan('sonnet'); spend.cost_cents += res.cost_cents; spend.calls += 1 }
  if (!res.ok) return { spec: null, error: res.error_message ?? 'the writer model did not answer' }
  if (res.outcome === 'truncated_mid_structure') return { spec: null, error: 'the writer ran out of room before finishing the spec' }
  const data = res.data
  if (!data || typeof data !== 'object' || !Object.keys(data).length) return { spec: null, error: 'the writer did not return a spec' }
  return { spec: normaliseSpec(data, { kind: p.kind, layout: p.layout, title: 'Untitled' }), error: null }
}

const CRITIC_SYSTEM = `You review a rendered business document (image of the page). Judge ONLY layout and readability: text overflowing or cut off, overlapping elements, cramped or empty pages, weak hierarchy, poor contrast, misaligned columns, a slide with too much text, a chart too small to read. Do NOT judge or mention any number's value — numbers are verified by code and are not your concern.
Return JSON only: {"ok": true|false, "issues": ["short, specific, fixable problem", …]} — at most 5 issues; "ok": true when it looks professional and nothing needs fixing.`

export async function critiquePage(p: { businessId: string; png: Buffer; layout: ArtifactLayout; title: string }, spend: ModelSpend): Promise<{ ok: boolean; issues: string[]; checked: boolean }> {
  const res = await callModel<{ ok?: boolean; issues?: unknown[] }>({
    businessId: p.businessId, agentKey: 'artifact_critic', role: 'judge', model: 'mind',
    systemPrompt: CRITIC_SYSTEM,
    userPrompt: [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: p.png.toString('base64') } },
      { type: 'text', text: 'Layout: ' + p.layout + '. Title: ' + p.title + '. Review the page.' },
    ],
    maxTokens: 5000, timeoutMs: 45_000, requestSummary: 'artifact/critique',
  }, {})
  spend.cost_cents += res.cost_cents; spend.calls += 1
  if (!res.ok || !res.data) return { ok: true, issues: [], checked: false }
  const issues = Array.isArray(res.data.issues) ? res.data.issues.filter((i): i is string => typeof i === 'string').map(i => i.slice(0, 240)).slice(0, 5) : []
  return { ok: res.data.ok === true || issues.length === 0, issues, checked: true }
}

const DESIGNER_SYSTEM = `You are a world-class editorial designer. Write ONE complete, self-contained HTML document (inline <style>, no external URLs — the renderer has no network) that renders the given SPEC as a beautiful printable page. Fonts available: Fraunces (display, use italic for titles and totals), Inter (body), Noto Sans. Use CSS @page for size and margins.

Numbers: the page has a read-only object window.ledger.figures[key] = {value, unit, source}. Do not type business numbers. Wherever a figure goes, write <span data-fig="KEY"></span> — the renderer fills it with the verified, formatted value. For a table, write <table data-table="TABLE_KEY"></table> and the renderer fills its rows; for a chart write <div data-chart="INDEX"></div> where INDEX is the chart block's position in the spec (0-based among chart blocks) and the renderer places a verified SVG chart there. A dollar amount or percentage you type is printed as "unknown".

No <script> unless the spec's layout is mini_app. Return ONLY the HTML.`

export async function writeSourceHtml(p: { businessId: string; spec: ArtifactSpec; catalogue: string; critique?: string[] | null; prior?: string | null }, spend: ModelSpend): Promise<{ html: string | null; error: string | null }> {
  const parts = ['SPEC:', JSON.stringify(p.spec), '', 'DATA LEDGER KEYS:', p.catalogue]
  if (p.prior) parts.push('', 'PREVIOUS HTML (revise it):', p.prior.slice(0, 60_000))
  if (p.critique?.length) parts.push('', 'FIX THESE LAYOUT PROBLEMS SEEN IN THE RENDER:', ...p.critique.map(c => '- ' + c))
  const res = await callModel({
    businessId: p.businessId, agentKey: 'artifact_writer', role: 'document', model: 'sonnet',
    systemPrompt: DESIGNER_SYSTEM, userPrompt: parts.join('\n'), maxTokens: 12000, timeoutMs: 120_000,
    requestSummary: 'artifact/source-html' + (p.critique?.length ? '/fix' : ''),
  })
  spend.cost_cents += res.cost_cents; spend.calls += 1
  if (!res.ok || !res.raw) return { html: null, error: res.error_message ?? 'the designer model did not answer' }
  if (res.outcome === 'ok_at_ceiling' || res.outcome === 'truncated_mid_structure') return { html: null, error: 'the designer ran out of room before finishing the page' }
  const m = /<!DOCTYPE html[\s\S]*<\/html>/i.exec(res.raw) ?? /<html[\s\S]*<\/html>/i.exec(res.raw)
  return m ? { html: m[0], error: null } : { html: null, error: 'the designer did not return an HTML document' }
}

/* ── FREE-DESIGN-1 — the page itself, designed from nothing ───────────────────────────────────── */

const FREE_SYSTEM = `You are the art director and designer for an Australian small business. You design ONE finished document as a single HTML page with its own CSS. It is printed to PDF and read on a phone. Nobody will recognise it as a template, because it is not one: composition, type, colour and ornament are all yours, chosen for this business, this document and this reader.

HOW TO WORK
- PROFESSIONAL BY DEFAULT. Unless the brief says the owner asked for something fun, this must look like work a good design studio made for a serious business: something the owner would hand to a bank, a supplier or a head office. Restrained palette (paper, ink, one main colour, at most one accent), calm type at sensible sizes, a clear grid, real alignment, generous space. No novelty themes, jokes, tilted or oversized gimmicks, neon, textures or costume styles. Professional does not mean the same every time: vary the layout, type, colour and rhythm from file to file.
- Decide the look first. You are given a few starting points; take the one that suits the document and make it specific to this shop. When fun was asked for, push it. If the owner asked for a look, theirs wins. Then every element obeys it.
- Avoid the generic report: a coloured cover band with a circle in the corner, a row of identical rounded cards, a left-border callout, italic serif headlines on cream, small grey capitals over everything. If yours starts to look like that, change it.
- Use the page. Real scale contrast, a composition that is not just a stack, and one considered detail made for this document (inline SVG or CSS: a rule system, a chart, a numeral, a fine line drawing; a cup, a pattern or something bolder when fun was asked for). No clip-art, no emoji as decoration, no known brand or character.
- Every page must look finished: nothing cut off, no overlap, no near-empty page, no heading left alone at the foot of a page (use break-inside: avoid on items and break-after: avoid on headings). Body text at least 10.5pt, text contrast at least 4.5 to 1.
- Lead with what the reader needs. Plain Australian English. No filler and no text about the document itself.

THE PAGE
- Put these on <html>: data-look (the starting point's id plus three or four words), data-paper, data-ink, data-primary, data-accent (hex colours you use; charts and the Word file follow them), data-fonts (up to three names, headline face first).
- Fonts you may name: ${FONTS.join(', ')}. They are loaded for you. Load nothing else: no links, scripts, web images or @import. Pictures you draw are inline SVG.
- Do not write @page rules. The page runs to its edges on the left, right and at the top of page one, so give your own side padding (at least 40px). Later pages get a 13mm band of the paper colour above and below, so nothing needs repeating there. Do not set a height on the whole document; fixed px or mm sizes elsewhere, no vh or vw.

REAL FIGURES AND RECORDS — leave markers; code fills them from the owner's records:
- <b data-fig="KEY"></b> prints one figure, already formatted with its $ or %.
- <article data-each="TABLE" data-where="category=Coffee" data-limit="12"> … </article> repeats that element for each row. Inside it: <span data-col="product"></span> prints a column, <i data-bar="revenue"></i> gets a width in per cent of the largest row, <span data-index></span> the position, <img data-photo> the item's own photo (price_list only; it disappears when there is none, so the item must still look right). Prefer this over tables for menus, catalogues and rankings.
- <table data-table="TABLE" data-columns="product,price" data-where="…" data-limit="…"></table> is filled with thead and tbody; number cells have class "n". Style table, th and td.
- <div data-chart="0" data-w="640" data-h="260"></div> draws the plan's chart of that number, in your colours.
- <span data-logo></span> the shop's logo, <time data-date></time> today's date.
Never write out rows, names, prices or totals from the records yourself: use the markers, and cover EVERY category or row the owner asked for. A dollar amount or percentage you type yourself is printed as "unknown", unless the owner typed it. Say nothing about allergies or diets; the allergens column prints itself with data-col="allergens".

The PLAN is the content someone already checked. Use its facts and order of importance; you may rewrite its words, drop weak parts and choose better markers. Keep the source compact (well under 500 lines): CSS classes and markers, not repetition.

Return only the HTML document, from <!DOCTYPE html> to </html>.`

const asHtml = (raw: string) => (/<!DOCTYPE html[\s\S]*<\/html>/i.exec(raw) ?? /<html[\s\S]*<\/html>/i.exec(raw))?.[0] ?? null

/** The cheap designer first; Claude only when it is not connected, fails, or sends something unusable. */
async function draw<T>(p: { businessId: string; system: string; user: string; maxTokens: number; cheapMs: number; strongMs: number; summary: string; json?: boolean; strong?: boolean; read: (raw: string) => T | null }, spend: ModelSpend): Promise<{ value: T | null; error: string | null; by: 'cheap' | 'strong' }> {
  let why: string | null = null
  if (!p.strong) {
    const c = await callDesigner({ businessId: p.businessId, agentKey: 'artifact_writer', role: 'document', system: p.system, user: p.user, maxTokens: p.maxTokens, timeoutMs: p.cheapMs, summary: p.summary, json: p.json })
    if (c.model) { spend.cost_cents += c.cost_cents; spend.calls += 1 }
    const value = c.ok ? p.read(c.raw) : null
    if (value !== null) return { value, error: null, by: 'cheap' }
    why = c.error ?? 'it was not usable'
    if (c.model) console.error('[artifacts/writer] ' + p.summary + ': ' + c.model + ' did not deliver, using Claude:', why)
  }
  const res = await callModel({ businessId: p.businessId, agentKey: 'artifact_writer', role: 'document', model: 'maker', systemPrompt: p.system, userPrompt: p.user, maxTokens: p.maxTokens, timeoutMs: p.strongMs, requestSummary: p.summary })
  spend.cost_cents += res.cost_cents; spend.calls += 1
  if (!res.ok || !res.raw) return { value: null, error: res.error_message ?? 'the designer did not answer', by: 'strong' }
  const value = p.read(res.raw)
  return { value, error: value === null ? 'the designer did not finish' : null, by: 'strong' }
}

export async function writeDesign(p: { businessId: string; request: string; spec: ArtifactSpec; catalogue: string; brand: BrandKit | null; directions: ReadonlyArray<{ id: string; idea: string }>; fun?: boolean; recent: readonly string[]; instruction?: string | null; /** Skip the cheap designer: its page did not pass. */ strong?: boolean; problems?: readonly string[] }, spend: ModelSpend): Promise<{ html: string | null; error: string | null; by?: 'cheap' | 'strong' }> {
  const r = await draw({
    businessId: p.businessId, system: FREE_SYSTEM, user: designBrief(p), maxTokens: 20_000, cheapMs: 90_000, strongMs: 130_000, summary: 'artifact/design', strong: p.strong, read: asHtml,
  }, spend)
  return { html: r.value, error: r.error, by: r.by }
}

/** Everything the designer is told. It names figures; it never carries their amounts. */
export function designBrief(p: { request: string; spec: ArtifactSpec; catalogue: string; brand: BrandKit | null; directions: ReadonlyArray<{ id: string; idea: string }>; fun?: boolean; recent: readonly string[]; instruction?: string | null; problems?: readonly string[] }): string {
  const b = p.brand
  return ['THE OWNER ASKED FOR: ' + p.request, p.instruction ? 'AND NOW SAYS: ' + p.instruction : '', 'SIZE: ' + pageSize(p.spec).words + '.',
    'BRAND: ' + (b?.name ?? 'no name set') + (b?.accent ? ' · colour ' + b.accent : '') + (b?.font ? ' · font ' + b.font : '') + (b?.logoUrl ? ' · has a logo' : ' · no logo') + '. Let the brand colour appear; it need not rule.',
    p.fun ? 'TONE: the owner asked for something fun or for a style of their own. Go for it, and keep it readable.' : 'TONE: professional. Distinctive and well made, never a novelty.',
    'STARTING POINTS:\n' + p.directions.map(d => '- ' + d.id + ': ' + d.idea).join('\n'),
    p.recent.length ? 'THEIR LAST FILES LOOKED LIKE THIS, so go somewhere else: ' + p.recent.join(' | ') : '',
    p.problems?.length ? 'AN EARLIER ATTEMPT WAS REJECTED FOR: ' + p.problems.join('; ') + '. Do not repeat it.' : '',
    'PLAN:\n' + JSON.stringify({ ...p.spec, theme: undefined }), 'RECORDS:\n' + p.catalogue].filter(Boolean).join('\n\n')
}
export const DESIGN_SYSTEM_PROMPT = () => FREE_SYSTEM

const PATCH_SYSTEM = `You change a finished HTML page exactly as asked and touch nothing else. Return JSON only: {"edits":[{"find":"an exact, unique piece of the page source","replace":"what goes there instead"}],"css":"rules added at the end of the page, if styling is all that is needed"}.
- "find" must be copied character for character from the source, long enough to appear once, short enough to be cheap.
- Prefer css for looks (size, colour, spacing) and edits for words and structure. Return only what the change needs.
- Markers such as data-fig, data-each, data-col, data-table, data-chart and data-photo are filled in with the owner's records afterwards: keep them, and use the same markers for any new figure (keys are listed). A dollar amount or percentage you type is printed as "unknown" unless the owner typed it.
- No scripts, links or web images.`

/** A small change to a finished page: what to replace, not the page again. */
export async function patchDesign(p: { businessId: string; html: string; instruction: string; catalogue?: string; problems?: boolean }, spend: ModelSpend): Promise<{ patch: DesignPatch | null; error: string | null }> {
  const r = await draw({
    businessId: p.businessId, system: PATCH_SYSTEM, json: true, maxTokens: 8000, cheapMs: 45_000, strongMs: p.problems ? 60_000 : 90_000, summary: 'artifact/design-' + (p.problems ? 'fix' : 'change'),
    user: (p.problems ? 'SOMEONE LOOKED AT THE PRINTED PAGE AND SAW THESE PROBLEMS. FIX THEM:\n' : 'THE OWNER WANTS THIS CHANGED:\n') + p.instruction + '\n\nPAGE SOURCE:\n' + p.html.slice(0, 90_000) + (p.catalogue ? '\n\nRECORDS:\n' + p.catalogue : ''),
    // A patch that would land nowhere is not an answer: Claude gets the job instead.
    read: raw => { const d = readPatch(parseLLMJsonOr<Record<string, unknown>>(raw, {}, 'artifacts/patch')); return (d.edits.length || d.css.trim()) && applyPatch(p.html, d).applied > 0 ? d : null },
  }, spend)
  return { patch: r.value, error: r.value ? null : r.error ?? 'the designer found nothing to change' }
}
