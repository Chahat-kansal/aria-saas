// BRAIN-8 P1/P2 — spec + ledger → a finished, self-contained HTML page. Pure; no I/O.
//
// FIXED TEMPLATES, DRIVEN BY THE MODEL'S STRUCTURED JSON. No model-written markup or script reaches
// this page: every string is escaped, every figure is substituted from the ledger by code, and the
// only script on any page is the fixed one in the mini-app layout (sort/filter), written here.
// Model-written free-form code renders ONLY in the sealed sandbox (sandbox-path.ts).

import type { ArtifactCheckIssue, ArtifactLedger, ArtifactSpec, LedgerTable, RenderedArtifact, SpecBlock } from '../types'
import { esc, formatFigure, formatValue, todayAu, UNKNOWN_TEXT } from '../design/format'
import { resolvePalette, FONT_LINK, type Palette } from '../design/tokens'
import { applyBrandKit, brandFontFamilyParam, type BrandKit } from '../design/brand-kit'
import { sizeRules, REEL_SECONDS, reelSceneCss, reelClockCss } from '../design/sizes'
import { renderChartSvg, resolveChart } from '../design/charts'
import { cleanModelText, htmlToText } from '../guards'
import { FIG_RE } from '../spec'

export interface RenderContext {
  ledger: ArtifactLedger
  issues: ArtifactCheckIssue[]
  palette: Palette
  /** "Fitzroy" style business name for the masthead; null → omitted, never invented. */
  businessName: string | null
  dateText: string
  /** PARITY-7 P1 — the owner's brand kit (logo/colour/font). Absent = house style only. */
  brand?: BrandKit | null
}

/** PARITY-7 P1 — the brand mark: the owner's logo (https only, checked in brand-kit.ts), else their Menu Builder emoji. */
export function brandMark(ctx: RenderContext, cls = 'logo'): string {
  const b = ctx.brand
  if (b?.logoUrl) return '<img class="' + cls + '" src="' + esc(b.logoUrl) + '" alt="' + esc(b.name ?? ctx.businessName ?? 'Logo') + '">'
  if (b?.logoEmoji) return '<span class="' + cls + ' emoji" aria-hidden="true">' + esc(b.logoEmoji) + '</span>'
  return ''
}

/** Model text → safe HTML with ledger figures substituted. */
export function inline(text: string, ctx: RenderContext): string {
  const cleaned = cleanModelText(text, ctx.issues)
  const parts: string[] = []
  let last = 0
  for (const m of cleaned.matchAll(FIG_RE)) {
    parts.push(esc(cleaned.slice(last, m.index)))
    const f = ctx.ledger.figures[m[1]!]
    if (!f) { ctx.issues.push({ code: 'unknown_key', detail: 'the text referenced a figure that does not exist: ' + m[1] }); parts.push('<span class="fig unknown">' + UNKNOWN_TEXT + '</span>') }
    else {
      if (f.value === null) ctx.issues.push({ code: 'unknown_figure', detail: f.label + ' is unknown (no verified figure)' })
      parts.push('<span class="fig' + (f.value === null ? ' unknown' : '') + '" data-source="' + esc(f.source_id) + '">' + esc(formatFigure(f)) + '</span>')
    }
    last = (m.index ?? 0) + m[0].length
  }
  parts.push(esc(cleaned.slice(last)))
  return parts.join('')
}

function tableHtml(t: LedgerTable, cols: string[] | undefined, limit: number, title: string | undefined, ctx: RenderContext, extraClass = ''): string {
  const columns = (cols && cols.length ? cols.map(k => t.columns.find(c => c.key === k)).filter(Boolean) : t.columns) as LedgerTable['columns']
  if (!columns.length) return ''
  const rows = t.rows.slice(0, limit)
  if (!rows.length) {
    ctx.issues.push({ code: 'empty_section', detail: t.label + ' has no rows' })
    return '<div class="empty">No rows yet for ' + esc(t.label.toLowerCase()) + '.</div>'
  }
  const num = (u: string) => u === 'AUD' || u === 'count' || u === 'percent' || u === 'hours'
  return '<figure class="tbl ' + extraClass + '">' + (title ? '<figcaption>' + esc(title) + '</figcaption>' : '')
    + '<table><thead><tr>' + columns.map(c => '<th' + (num(c.unit) ? ' class="n"' : '') + '>' + esc(c.label) + '</th>').join('') + '</tr></thead><tbody>'
    + rows.map(r => '<tr>' + columns.map(c => {
      const v = r[c.key]
      const cls = (num(c.unit) ? 'n' : '') + (v === null || v === undefined ? ' unknown' : '')
      const shown = v === null || v === undefined ? (c.unit === 'text' ? '' : UNKNOWN_TEXT) : formatValue(v as number | string, c.unit)
      return '<td' + (cls.trim() ? ' class="' + cls.trim() + '"' : '') + '>' + esc(shown) + '</td>'
    }).join('') + '</tr>').join('')
    + '</tbody></table><div class="src">Source: ' + esc(t.label) + (t.as_of ? ' · as of ' + esc(t.as_of.slice(0, 10).split('-').reverse().join('/')) : '') + '</div></figure>'
}

function menuSectionHtml(b: Extract<SpecBlock, { type: 'menu_section' }>, ctx: RenderContext): string {
  const t = ctx.ledger.tables[b.table ?? 'price_list']
  if (!t) { ctx.issues.push({ code: 'empty_section', detail: 'menu section "' + b.title + '" has no product list to read prices from' }); return '' }
  const want = (b.category ?? '').trim().toLowerCase()
  const rows = t.rows.filter(r => !want || String(r.category ?? '').trim().toLowerCase() === want)
  if (!rows.length) { ctx.issues.push({ code: 'empty_section', detail: 'menu section "' + b.title + '" matched no products' }); return '' }
  return '<section class="menu-sec"><h2>' + inline(b.title, ctx) + '</h2>' + (b.note ? '<p class="menu-note">' + inline(b.note, ctx) + '</p>' : '')
    + '<ul class="menu-items">' + rows.slice(0, 40).map(r => '<li><span class="mi-name">' + esc(r.product ?? '') + '</span><span class="mi-dots"></span><span class="mi-price' + (r.price === null ? ' unknown' : '') + '">'
      + esc(r.price === null || r.price === undefined ? 'price unknown' : formatValue(r.price as number, 'AUD')) + '</span>'
      + (r.allergens ? '<span class="mi-tags">Allergens: ' + esc(r.allergens) + '</span>' : '') + '</li>').join('') + '</ul></section>'
}

export function blockHtml(b: SpecBlock, ctx: RenderContext, size: { chartW: number; chartH: number } = { chartW: 640, chartH: 280 }): string {
  switch (b.type) {
    case 'heading': return '<h' + (b.level ?? 2) + '>' + inline(b.text, ctx) + '</h' + (b.level ?? 2) + '>'
    case 'paragraph': return '<p>' + inline(b.text, ctx) + '</p>'
    case 'bullets': return '<ul class="bul">' + b.items.map(i => '<li>' + inline(i, ctx) + '</li>').join('') + '</ul>'
    case 'kpis': {
      const cards = b.figures.map(k => {
        const f = ctx.ledger.figures[k]
        if (!f) { ctx.issues.push({ code: 'unknown_key', detail: 'KPI references a figure that does not exist: ' + k }); return '' }
        if (f.value === null) ctx.issues.push({ code: 'unknown_figure', detail: f.label + ' is unknown (no verified figure)' })
        return '<div class="kpi"><div class="kpi-l">' + esc(f.label) + '</div><div class="kpi-v' + (f.value === null ? ' unknown' : '') + '">' + esc(formatFigure(f)) + '</div></div>'
      }).filter(Boolean)
      return cards.length ? '<div class="kpis k' + Math.min(4, cards.length) + '">' + cards.join('') + '</div>' : ''
    }
    case 'table': {
      const t = ctx.ledger.tables[b.table]
      if (!t) { ctx.issues.push({ code: 'unknown_key', detail: 'table does not exist: ' + b.table }); return '' }
      return tableHtml(t, b.columns, b.limit ?? 20, b.title ?? t.label, ctx)
    }
    case 'chart': {
      const input = resolveChart(ctx.ledger, b)
      if (!input) { ctx.issues.push({ code: 'empty_section', detail: 'chart "' + (b.title ?? b.table ?? '') + '" has nothing to plot' }); return '' }
      const svg = renderChartSvg(input, ctx.palette, { width: size.chartW, height: size.chartH })
      if (!svg) { ctx.issues.push({ code: 'unknown_figure', detail: 'chart "' + (b.title ?? '') + '": every value is unknown, so it was not drawn' }); return '<div class="empty">' + esc(b.title ?? 'Chart') + ': no verified figures to plot yet.</div>' }
      return '<figure class="chart">' + (b.title ? '<figcaption>' + inline(b.title, ctx) + '</figcaption>' : '') + svg + '</figure>'
    }
    case 'callout': return '<aside class="callout ' + (b.tone ?? 'info') + '">' + inline(b.text, ctx) + '</aside>'
    case 'menu_section': return menuSectionHtml(b, ctx)
    case 'quote': return '<blockquote>' + inline(b.text, ctx) + (b.by ? '<cite>' + esc(b.by) + '</cite>' : '') + '</blockquote>'
    case 'divider': return '<hr>'
    case 'signature': return '<div class="sig"><div class="sig-line"></div>' + (b.name ? '<div class="sig-n">' + esc(b.name) + '</div>' : '') + (b.role ? '<div class="sig-r">' + esc(b.role) + '</div>' : '') + '</div>'
  }
}

/* ── CSS ──────────────────────────────────────────────────────────────────────────────────────── */

function baseCss(p: Palette, spec: ArtifactSpec): string {
  const pad = spec.theme.density === 'airy' ? 1.25 : spec.theme.density === 'compact' ? 0.8 : 1
  const h1 = spec.theme.headline_scale === 'xl' ? 64 : spec.theme.headline_scale === 'large' ? 48 : 38
  return `*{box-sizing:border-box;margin:0;padding:0}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{background:${p.paper};color:${p.ink};font-family:${p.bodyFont};font-size:${(10.5 * (pad > 1 ? 1.03 : 1)).toFixed(1)}pt;line-height:1.55;font-feature-settings:"tnum" 1,"ss01" 1;-webkit-font-smoothing:antialiased}
.page{padding:${(14 * pad).toFixed(1)}mm ${(16 * pad).toFixed(1)}mm}
.mast{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:8.5pt;letter-spacing:.14em;text-transform:uppercase;color:${p.muted};border-bottom:1px solid ${p.rule};padding-bottom:8px;margin-bottom:${(18 * pad).toFixed(0)}px}
.mast b{color:${p.primary};font-weight:600}
h1{font-family:${p.displayFont};font-style:italic;font-weight:600;font-size:${h1}pt;line-height:1.02;letter-spacing:-.015em;color:${p.primary};margin:0 0 10px}
.sub{font-size:13pt;color:${p.muted};max-width:46em;margin-bottom:${(20 * pad).toFixed(0)}px}
h2{font-family:${p.displayFont};font-style:italic;font-weight:600;font-size:19pt;color:${p.primary};margin:${(22 * pad).toFixed(0)}px 0 8px;line-height:1.15;break-after:avoid}
h3{font-size:11pt;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:${p.muted};margin:${(16 * pad).toFixed(0)}px 0 6px;break-after:avoid}
p{margin:0 0 10px;max-width:48em}
ul.bul{margin:0 0 12px 1.1em}ul.bul li{margin:3px 0;padding-left:4px}ul.bul li::marker{color:${p.accent}}
.fig{font-weight:600;color:${p.ink};white-space:nowrap}
.unknown{color:${p.warn};font-style:italic;font-weight:500}
.kpis{display:grid;gap:12px;margin:12px 0 18px}.kpis.k1{grid-template-columns:1fr}.kpis.k2{grid-template-columns:1fr 1fr}.kpis.k3{grid-template-columns:repeat(3,1fr)}.kpis.k4{grid-template-columns:repeat(4,1fr)}
.kpi{background:${p.surface};border-radius:12px;padding:${(14 * pad).toFixed(0)}px 16px;border-top:3px solid ${p.accent};break-inside:avoid}
.kpi-l{font-size:8.5pt;letter-spacing:.08em;text-transform:uppercase;color:${p.muted};margin-bottom:6px}
.kpi-v{font-family:${p.displayFont};font-style:italic;font-weight:600;font-size:24pt;line-height:1.05;color:${p.primary}}
.kpi-v.unknown{font-size:16pt;color:${p.warn}}
figure{margin:14px 0 18px;break-inside:avoid}figcaption{font-weight:600;font-size:10pt;margin-bottom:8px;color:${p.ink}}
figure.chart svg{max-width:100%;height:auto;display:block}
table{width:100%;border-collapse:collapse;font-size:9.5pt}
thead th{text-align:left;font-size:8pt;letter-spacing:.08em;text-transform:uppercase;color:${p.muted};font-weight:600;padding:7px 8px;border-bottom:1.5px solid ${p.primary}}
td{padding:7px 8px;border-bottom:1px solid ${p.rule}}tbody tr:nth-child(even) td{background:${p.surface}}
.n{text-align:right;font-variant-numeric:tabular-nums}
.src{font-size:7.5pt;color:${p.muted};margin-top:5px}
.callout{border-left:4px solid ${p.accent};background:${p.surface};padding:12px 16px;border-radius:0 10px 10px 0;margin:12px 0 16px;break-inside:avoid}
.callout.good{border-color:${p.good}}.callout.warn{border-color:${p.warn}}
blockquote{font-family:${p.displayFont};font-style:italic;font-size:15pt;color:${p.primary};border-left:3px solid ${p.accent};padding:4px 0 4px 16px;margin:14px 0}
blockquote cite{display:block;font-family:${p.bodyFont};font-style:normal;font-size:9pt;color:${p.muted};margin-top:6px}
hr{border:none;border-top:1px solid ${p.rule};margin:18px 0}
.empty{font-style:italic;color:${p.muted};padding:10px 0}
.sig{margin-top:36px;width:240px}.sig-line{border-bottom:1px solid ${p.ink};height:42px;margin-bottom:6px}.sig-n{font-weight:600}.sig-r{color:${p.muted};font-size:9pt}
.foot{margin-top:26px;padding-top:8px;border-top:1px solid ${p.rule};font-size:7.5pt;color:${p.muted};display:flex;justify-content:space-between}
.notes{margin-top:18px;font-size:8.5pt;color:${p.muted}}`
}

function pageRules(spec: ArtifactSpec, p: Palette): string {
  const foot = `@bottom-right{content:"Page " counter(page) " of " counter(pages);font:8pt Inter,system-ui,sans-serif;color:${p.muted}}`
  switch (spec.layout) {
    case 'deck': return '@page{size:338.67mm 190.5mm;margin:0}'
    case 'dashboard': return `@page{size:A4 landscape;margin:12mm 12mm 14mm;${foot}}`
    case 'poster': return '@page{size:A3;margin:0}'
    case 'reel': return '' // sizeRules() sets the canvas (default: Instagram story)
    case 'menu': return '@page{size:A4;margin:0}'
    case 'letter': return `@page{size:A4;margin:18mm 18mm 20mm}`
    default: return `@page{size:A4;margin:14mm 0 16mm;${foot}}@page:first{margin-top:0}`
  }
}

function layoutCss(spec: ArtifactSpec, p: Palette): string {
  switch (spec.layout) {
    case 'report': case 'one_pager': case 'invoice': case 'board': case 'live_numbers': case 'tool_app': return `
.cover{background:${p.primary};color:${p.onPrimary};padding:22mm 16mm 14mm;position:relative;overflow:hidden}
.cover+.page{padding-top:9mm}
.cover::after{content:"";position:absolute;right:-30mm;top:-30mm;width:90mm;height:90mm;border-radius:50%;background:${p.accent};opacity:.22}
.cover h1{color:${p.onPrimary};position:relative}.cover .sub{color:${p.onPrimary};opacity:.86;position:relative;margin-bottom:0}
.cover .mast{color:${p.onPrimary};opacity:.8;border-color:rgba(255,255,255,.25)}.cover .mast b{color:${p.onPrimary}}`
    case 'letter': return `.page{padding:0}@media screen{.page{padding:18mm}}.lh{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid ${p.primary};padding-bottom:10px;margin-bottom:26px}
.lh .brand{font-family:${p.displayFont};font-style:italic;font-weight:600;font-size:22pt;color:${p.primary}}.lh .date{color:${p.muted};font-size:9.5pt}
h1{font-size:20pt;margin-bottom:14px}`
    case 'deck': return `.page{padding:0}
.slide{width:338.67mm;height:190.5mm;padding:16mm 20mm;position:relative;overflow:hidden;break-after:page;display:flex;flex-direction:column;background:${p.paper}}
.slide:last-child{break-after:auto}
.slide .bar{position:absolute;left:0;top:0;bottom:0;width:7mm;background:${p.primary}}
.slide h1{font-size:34pt}.slide h2.st{font-size:28pt;margin:0 0 10px}.slide .ssub{color:${p.muted};font-size:13pt;margin-bottom:12px}
.slide.title{background:${p.primary};color:${p.onPrimary};justify-content:center}.slide.title h1{color:${p.onPrimary};font-size:48pt}.slide.title .ssub{color:${p.onPrimary};opacity:.85}
.slide.title .mast{color:${p.onPrimary};opacity:.85;border-color:rgba(255,255,255,.3);position:absolute;left:20mm;right:20mm;top:14mm}.slide.title .mast b{color:${p.onPrimary}}
.slide.title::after{content:"";position:absolute;right:-40mm;bottom:-40mm;width:130mm;height:130mm;border-radius:50%;background:${p.accent};opacity:.25}
.slide .body{flex:1;display:flex;flex-direction:column;justify-content:center;font-size:14pt}
.slide .pn{position:absolute;right:14mm;bottom:9mm;font-size:9pt;color:${p.muted}}
.slide .kpi-v{font-size:34pt}`
    case 'menu': return `.page{padding:18mm 20mm;min-height:297mm;border:10px solid ${p.paper};outline:1.5px solid ${p.primary};outline-offset:-16px}
.menu-head{text-align:center;margin:6mm 0 10mm}.menu-head h1{font-size:46pt}.menu-head .sub{margin:0 auto}
.menu-head .orn{color:${p.accent};letter-spacing:.6em;font-size:10pt;margin:6px 0}
.menu-sec{break-inside:avoid;margin-bottom:8mm}.menu-sec h2{text-align:center;font-size:20pt;margin:0 0 4mm}
.menu-note{text-align:center;color:${p.muted};font-size:9.5pt;margin:-2mm auto 4mm}
.menu-items{list-style:none;max-width:150mm;margin:0 auto}.menu-items li{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;padding:3px 0}
.mi-name{font-weight:500}.mi-dots{flex:1;border-bottom:1.5px dotted ${p.rule};transform:translateY(-3px);min-width:16px}
.mi-price{font-family:${p.displayFont};font-style:italic;font-weight:600;color:${p.primary}}.mi-tags{flex-basis:100%;font-size:8pt;color:${p.muted}}`
    case 'poster': return `.page{min-height:420mm;padding:24mm;display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden;background:${p.paper}}
.page::before{content:"";position:absolute;left:-60mm;top:-60mm;width:220mm;height:220mm;border-radius:50%;background:${p.accent};opacity:.22}
.page::after{content:"";position:absolute;right:-50mm;bottom:-50mm;width:170mm;height:170mm;border-radius:50%;background:${p.primary};opacity:.12}
.page>*{position:relative}h1{font-size:${spec.theme.headline_scale === 'normal' ? 54 : 84}pt;line-height:.95}.sub{font-size:20pt}
.page p,.page li{font-size:16pt}.kpi-v{font-size:44pt}
.menu-sec h2{font-size:30pt;margin:0 0 4mm}.menu-items{list-style:none;margin:0}.menu-items li{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px;padding:5px 0;font-size:20pt}
.mi-name{font-weight:500}.mi-dots{flex:1;border-bottom:2px dotted ${p.rule};transform:translateY(-4px);min-width:20px}
.mi-price{font-family:${p.displayFont};font-style:italic;font-weight:600;color:${p.primary};font-size:24pt}.mi-tags{flex-basis:100%;font-size:11pt;color:${p.muted}}.menu-note{color:${p.muted}}`
    case 'dashboard': return `.page{padding:0}@media screen{.page{padding:10mm 12mm}}.kpis.k4{grid-template-columns:repeat(4,1fr)}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
h1{font-size:30pt}`
    case 'reel': return reelCss(spec, p)
    case 'mini_app': return `.page{max-width:980px;margin:0 auto}.toolbar{display:flex;gap:8px;margin:6px 0 10px}
.toolbar input{flex:1;padding:8px 12px;border:1px solid ${p.rule};border-radius:10px;font:inherit;background:#fff;color:${p.ink}}
th[data-k]{cursor:pointer}th[data-k]:hover{color:${p.primary}}`
  }
}

/* ── layouts ──────────────────────────────────────────────────────────────────────────────────── */

function mast(ctx: RenderContext, kindLabel: string): string {
  return '<div class="mast"><span>' + brandMark(ctx, 'mlogo') + (ctx.businessName ? '<b>' + esc(ctx.businessName) + '</b> · ' : '') + esc(kindLabel) + '</span><span>' + esc(ctx.dateText) + '</span></div>'
}

function footer(ctx: RenderContext): string {
  return '<div class="foot"><span>Prepared with Aria · every figure is from your own records</span><span>' + esc(ctx.dateText) + '</span></div>'
}

function bodyFor(spec: ArtifactSpec, ctx: RenderContext): string {
  const blocks = (bs: SpecBlock[], size?: { chartW: number; chartH: number }) => bs.map(b => blockHtml(b, ctx, size)).join('\n')
  const title = inline(spec.title, ctx)
  const sub = spec.subtitle ? '<div class="sub">' + inline(spec.subtitle, ctx) + '</div>' : ''
  switch (spec.layout) {
    case 'report': case 'one_pager': case 'invoice':
      return '<header class="cover">' + mast(ctx, spec.layout === 'invoice' ? 'Statement' : 'Report') + '<h1>' + title + '</h1>' + sub + '</header><main class="page">' + blocks(spec.blocks) + footer(ctx) + '</main>'
    case 'letter':
      return '<main class="page"><div class="lh"><div class="brand">' + brandMark(ctx, 'mlogo') + esc(ctx.businessName ?? '') + '</div><div class="date">' + esc(ctx.dateText) + '</div></div><h1>' + title + '</h1>' + sub + blocks(spec.blocks) + '</main>'
    case 'deck': {
      const slides = spec.slides && spec.slides.length ? spec.slides : [{ title: spec.title, blocks: spec.blocks }]
      const total = slides.length + 1
      return '<main class="page"><section class="slide title"><div class="mast">' + (ctx.businessName ? '<b>' + esc(ctx.businessName) + '</b>' : '') + '<span>' + esc(ctx.dateText) + '</span></div><h1>' + title + '</h1>' + (spec.subtitle ? '<div class="ssub">' + inline(spec.subtitle, ctx) + '</div>' : '') + '</section>'
        + slides.map((s, i) => '<section class="slide"><div class="bar"></div><h2 class="st">' + inline(s.title, ctx) + '</h2>' + (s.subtitle ? '<div class="ssub">' + inline(s.subtitle, ctx) + '</div>' : '') + '<div class="body">' + blocks(s.blocks, { chartW: 1000, chartH: 380 }) + '</div><div class="pn">' + (i + 2) + ' / ' + total + '</div></section>').join('')
        + '</main>'
    }
    case 'menu':
      return '<main class="page"><div class="menu-head">' + brandMark(ctx, 'menu-logo') + (ctx.businessName ? '<div class="mast" style="justify-content:center;border:none">' + esc(ctx.businessName) + '</div>' : '') + '<h1>' + title + '</h1><div class="orn">✦ ✦ ✦</div>' + sub + '</div>' + blocks(spec.blocks) + '<div class="notes">Prices from your product list as of ' + esc(ctx.dateText) + '. Allergen notes are only those you entered on each product.</div></main>'
    case 'poster':
      return '<main class="page"><div>' + mast(ctx, 'Notice') + '<h1>' + title + '</h1>' + sub + '</div><div>' + blocks(spec.blocks, { chartW: 900, chartH: 380 }) + '</div></main>'
    case 'dashboard': {
      const kpiBlocks = spec.blocks.filter(b => b.type === 'kpis')
      const charts = spec.blocks.filter(b => b.type === 'chart' || b.type === 'table')
      const rest = spec.blocks.filter(b => b.type !== 'kpis' && b.type !== 'chart' && b.type !== 'table')
      return '<main class="page">' + mast(ctx, 'Dashboard') + '<h1>' + title + '</h1>' + sub + blocks(kpiBlocks) + '<div class="grid2">' + charts.map(b => '<div>' + blockHtml(b, ctx, { chartW: 480, chartH: 240 }) + '</div>').join('') + '</div>' + blocks(rest) + footer(ctx) + '</main>'
    }
    case 'reel': {
      // PARITY-7 P2 (C9) — one scene per block, a title card first and a brand card last. Every
      // figure is still a ledger value (blockHtml); the motion is pure CSS driven by --t (seconds).
      const body = spec.blocks.slice(0, 6)
      const scenes = [
        '<div class="sc-title">' + brandMark(ctx, 'reel-logo') + '<h1>' + title + '</h1>' + sub + '</div>',
        ...body.map(b => blockHtml(b, ctx, { chartW: 900, chartH: 520 })).filter(h => h.trim()),
        '<div class="sc-end">' + brandMark(ctx, 'reel-logo') + (ctx.businessName ? '<div class="end-name">' + esc(ctx.businessName) + '</div>' : '') + '<div class="end-date">' + esc(ctx.dateText) + '</div></div>',
      ]
      return '<main class="page reel">' + scenes.map((h, i) => '<section class="scene s' + i + '">' + h + '</section>').join('') + '<div class="reel-bar"></div></main>'
    }
    case 'board': case 'live_numbers': case 'tool_app':
      // These layouts have their own renderers (src/lib/artifacts/{board,live,mini-app}); a spec that
      // reaches this template prints as a plain one-pager so nothing is ever blank.
      return '<header class="cover">' + mast(ctx, 'Report') + '<h1>' + title + '</h1>' + sub + '</header><main class="page">' + blocks(spec.blocks) + footer(ctx) + '</main>'
    case 'mini_app':
      return '<main class="page">' + mast(ctx, 'Tool') + '<h1>' + title + '</h1>' + sub + '<div class="toolbar"><input id="q" type="search" placeholder="Filter rows…" aria-label="Filter rows"></div>' + blocks(spec.blocks) + footer(ctx) + '</main>'
  }
}

/** PARITY-7 P1 — the logo in a masthead / letterhead / menu head. */
const BRAND_CSS = `.mlogo{height:22px;width:auto;max-width:90px;object-fit:contain;vertical-align:middle;margin-right:8px;border-radius:4px}.mlogo.emoji{font-size:16px;margin-right:6px}
.lh .brand .mlogo{height:40px;max-width:140px}.menu-logo{display:block;height:64px;width:auto;max-width:160px;object-fit:contain;margin:0 auto 8px}.menu-logo.emoji{font-size:40px;text-align:center}`

/** The ONE script any template carries: filter + sort for the mini-app layout. Fixed code, no data. */
const MINI_APP_SCRIPT = `<script>(function(){var q=document.getElementById('q');function rows(){return Array.prototype.slice.call(document.querySelectorAll('tbody tr'))}
if(q)q.addEventListener('input',function(){var v=q.value.toLowerCase();rows().forEach(function(r){r.style.display=r.textContent.toLowerCase().indexOf(v)>=0?'':'none'})});
Array.prototype.forEach.call(document.querySelectorAll('table'),function(t){Array.prototype.forEach.call(t.querySelectorAll('thead th'),function(th,i){th.setAttribute('data-k',i);var asc=true;th.addEventListener('click',function(){var b=t.querySelector('tbody');var rs=Array.prototype.slice.call(b.rows);rs.sort(function(a,c){var x=a.cells[i].textContent,y=c.cells[i].textContent;var nx=parseFloat(x.replace(/[^0-9.-]/g,'')),ny=parseFloat(y.replace(/[^0-9.-]/g,''));var r=(!isNaN(nx)&&!isNaN(ny))?nx-ny:x.localeCompare(y);return asc?r:-r});asc=!asc;rs.forEach(function(r){b.appendChild(r)})})})})})()</script>`

export interface RenderOptions {
  businessName?: string | null
  tz?: string
  now?: Date
  /** PARITY-7 P1 — applied to every artifact when present. */
  brand?: BrandKit | null
}

/** PARITY-7 P2 — the reel's scenes: big type on a fixed canvas, each scene faded in/out by --t. */
function reelCss(spec: ArtifactSpec, p: Palette): string {
  const n = Math.min(6, spec.blocks.length) + 2
  return `.page.reel{position:relative;overflow:hidden;background:${p.primary};color:${p.onPrimary};padding:0}
.page.reel::before{content:"";position:absolute;width:140%;height:60%;left:-20%;top:calc(-30% + var(--t) * 1.2%);border-radius:50%;background:${p.accent};opacity:.28}
.scene{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;padding:120px 90px;font-size:44px;line-height:1.25}
.scene h1{color:${p.onPrimary};font-size:120px;line-height:1}.scene .sub{color:${p.onPrimary};opacity:.85;font-size:46px;margin-top:24px}
.scene h2{color:${p.onPrimary};font-size:84px}.scene p,.scene li{font-size:48px;max-width:none}
.scene .kpis{grid-template-columns:1fr!important;gap:36px}.scene .kpi{background:rgba(255,255,255,.1);border-top-color:${p.accent};padding:36px 44px}
.scene .kpi-l{color:${p.onPrimary};opacity:.8;font-size:30px}.scene .kpi-v{color:${p.onPrimary};font-size:110px}
.scene .menu-items{list-style:none;margin:0}.scene .menu-items li{display:flex;flex-wrap:wrap;align-items:baseline;gap:14px;font-size:52px;padding:10px 0}.scene .mi-dots{flex:1;border-bottom:3px dotted rgba(255,255,255,.35);min-width:30px}.scene .mi-price{font-family:${p.displayFont};font-style:italic;font-weight:600}.scene .mi-price{color:${p.onPrimary};font-size:60px}.scene .mi-dots{border-color:rgba(255,255,255,.35)}.scene .mi-tags{color:${p.onPrimary};opacity:.75;font-size:26px}
.scene .menu-sec h2{text-align:left}.scene figure.chart{background:${p.paper};border-radius:28px;padding:30px}
.scene .callout{background:rgba(255,255,255,.1);color:${p.onPrimary};font-size:52px}.scene .fig{color:${p.onPrimary}}.scene .unknown{color:${p.accent}}
.scene table{font-size:34px;color:${p.onPrimary}}.scene thead th{color:${p.onPrimary}}.scene .src{color:${p.onPrimary};opacity:.7;font-size:22px}
.sc-title,.sc-end{display:flex;flex-direction:column;gap:20px}.sc-end{align-items:center;text-align:center}
.end-name{font-family:${p.displayFont};font-style:italic;font-weight:600;font-size:110px;line-height:1.05}.end-date{font-size:32px;opacity:.8}
.reel-logo{width:200px;height:200px;object-fit:contain;border-radius:28px;background:#fff;padding:14px}.reel-logo.emoji{display:flex;align-items:center;justify-content:center;font-size:120px;background:rgba(255,255,255,.12)}
.reel-bar{position:absolute;left:0;bottom:0;height:12px;background:${p.accent};width:calc(var(--t) / ${REEL_SECONDS} * 100%)}
${reelSceneCss(n)}`
}

/** spec + ledger → page. Every issue found while rendering is appended to `issues`. */
export function renderArtifactHtml(spec: ArtifactSpec, ledger: ArtifactLedger, issues: ArtifactCheckIssue[], opts: RenderOptions = {}): RenderedArtifact {
  const { palette: basePalette, accentRejected } = resolvePalette(spec.theme)
  if (accentRejected) issues.push({ code: 'contrast', detail: accentRejected + ' — used the palette accent instead' })
  // PARITY-7 P1 — the brand kit on top of the palette (its own contrast check; refusals are reported).
  const branded = applyBrandKit(basePalette, opts.brand ?? null, spec.theme.accent)
  for (const n of branded.notes) issues.push({ code: 'contrast', detail: n })
  const palette = branded.palette
  const ctx: RenderContext = { ledger, issues, palette, businessName: opts.businessName ?? opts.brand?.name ?? ledger.business_name, dateText: todayAu(opts.tz ?? ledger.tz ?? undefined, opts.now), brand: opts.brand ?? null }
  const brandFont = brandFontFamilyParam(opts.brand?.font ?? null)
  const fontLink = brandFont ? FONT_LINK.replace('&display=swap', '&' + brandFont + '&display=swap') : FONT_LINK
  const body = bodyFor(spec, ctx)
  const html = '<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>' + esc(spec.title.replace(FIG_RE, '')) + '</title>'
    + '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="' + esc(fontLink) + '">'
    + '<style>' + pageRules(spec, palette) + baseCss(palette, spec) + layoutCss(spec, palette) + BRAND_CSS + sizeRules(spec) + (spec.layout === 'reel' ? reelClockCss() : '') + '</style></head><body>'
    + body + (spec.layout === 'mini_app' ? MINI_APP_SCRIPT : '') + '</body></html>'
  return { html, text: htmlToText(html) }
}
