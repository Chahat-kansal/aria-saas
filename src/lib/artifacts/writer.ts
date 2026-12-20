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
  const res = await callModel<Record<string, unknown>>({
    businessId: p.businessId, agentKey: 'artifact_writer', role: 'document', model: 'sonnet',
    systemPrompt: SYSTEM, userPrompt: parts.join('\n'), maxTokens: 6000, timeoutMs: 90_000,
    requestSummary: 'artifact/spec' + (p.editInstruction ? '/edit' : p.critique ? '/fix' : ''),
  }, {})
  spend.cost_cents += res.cost_cents; spend.calls += 1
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
    businessId: p.businessId, agentKey: 'artifact_critic', role: 'judge', model: 'haiku',
    systemPrompt: CRITIC_SYSTEM,
    userPrompt: [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: p.png.toString('base64') } },
      { type: 'text', text: 'Layout: ' + p.layout + '. Title: ' + p.title + '. Review the page.' },
    ],
    maxTokens: 500, timeoutMs: 45_000, requestSummary: 'artifact/critique',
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
