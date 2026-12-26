/**
 * FREE-DESIGN-1 — every document designed from scratch, instead of poured into one template.
 *
 * The model writes the page (HTML and CSS). It never writes a business figure: it leaves markers, and code here fills
 * them from the ledger. Nothing it writes can run or reach out: the page is parsed, anything that executes or loads is
 * removed, a no-network rule is baked into the page itself, and it is printed with page JavaScript off.
 *
 *   <b data-fig="revenue_7d"></b>                       one figure
 *   <table data-table="price_list" data-columns="…">    a filled table
 *   <article data-each="price_list" data-where="category=Coffee"> <h3 data-col="product"></h3> … </article>
 *   <i data-bar="revenue"></i>                          a bar as wide as that row's share of the largest
 *   <div data-chart="0"></div> · <img data-photo> · <span data-logo></span> · <time data-date></time>
 */
import { load, type CheerioAPI } from 'cheerio'
import type { ArtifactCheckIssue, ArtifactLayout, ArtifactLedger, ArtifactSpec, LedgerTable, SpecBlock } from '../types'
import { scrubDietaryClaims, scrubModelText } from '../guards'
import { formatFigure, formatValue, todayAu, UNKNOWN_TEXT } from './format'
import { renderChartSvg, resolveChart } from './charts'
import { sizePx } from './sizes'
import { contrastRatio, parseHex, resolvePalette, type CustomLook } from './tokens'
import type { BrandKit } from './brand-kit'

/** Layouts the designer draws. Reels and interactive pages keep their own makers. */
export const FREE_LAYOUTS: ReadonlySet<ArtifactLayout> = new Set(['report', 'one_pager', 'deck', 'menu', 'poster', 'invoice', 'dashboard', 'letter'])
/** On unless switched off: ARIA_FREE_DESIGN=0 goes back to the templates. */
export const isFreeDesignOn = (env: Record<string, string | undefined> = process.env) => env.ARIA_FREE_DESIGN !== '0'

/** Fonts a page may ask for (all on Google Fonts, all free for commercial use). */
export const FONTS = ['Inter', 'Fraunces', 'Outfit', 'Manrope', 'Space Grotesk', 'DM Sans', 'DM Serif Display', 'Playfair Display', 'Cormorant Garamond', 'Bebas Neue', 'Anton', 'Archivo', 'Archivo Black', 'Archivo Narrow', 'Barlow Condensed', 'Oswald', 'Syne', 'Unbounded', 'Bricolage Grotesque', 'Instrument Serif', 'Instrument Sans', 'Young Serif', 'Abril Fatface', 'Alfa Slab One', 'Lora', 'Libre Baskerville', 'Newsreader', 'Spectral', 'Karla', 'Work Sans', 'Sora', 'Epilogue', 'Rubik', 'Caveat', 'Permanent Marker', 'Pacifico', 'Yeseva One', 'Limelight', 'Monoton', 'Righteous', 'Special Elite', 'IBM Plex Mono', 'Space Mono', 'JetBrains Mono', 'Courier Prime'] as const
/** Faces drawn in one weight only: asking for others would make the font request fail. */
const ONE_WEIGHT = new Set<string>(['DM Serif Display', 'Bebas Neue', 'Anton', 'Archivo Black', 'Instrument Serif', 'Young Serif', 'Abril Fatface', 'Alfa Slab One', 'Permanent Marker', 'Pacifico', 'Yeseva One', 'Limelight', 'Monoton', 'Righteous', 'Special Elite'])
const TWO_WEIGHTS = new Set<string>(['Space Mono', 'Courier Prime', 'Libre Baskerville'])

export function fontLink(names: readonly string[]): string {
  const use = [...new Set(names)].filter(n => (FONTS as readonly string[]).includes(n)).slice(0, 4)
  if (!use.length) return ''
  return '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?' + use.map(n => 'family=' + n.replace(/ /g, '+') + (ONE_WEIGHT.has(n) ? '' : TWO_WEIGHTS.has(n) ? ':wght@400;700' : ':wght@400;500;600;700')).join('&amp;') + '&amp;display=swap">'
}

/**
 * Starting points, so two files in a row do not come out alike. The designer picks one and makes it its own.
 * Professional ones are the default (founder, 26 Dec 2026: "different designs but professional"); the playful ones are
 * for an owner who asks for something fun, or names a style.
 */
export const PRO_DIRECTIONS: ReadonlyArray<{ id: string; idea: string }> = [
  { id: 'annual-report', idea: 'annual report of a well-run company: wide margins, one large opening statement, thin rules, a restrained deep colour' },
  { id: 'consulting-brief', idea: 'strategy firm brief: every section opens with its conclusion as a full sentence, evidence below, white page, one dark blue or green' },
  { id: 'financial-press', idea: 'business newspaper: clear serif headlines, narrow columns, hairline rules, small precise charts, a pale tinted paper' },
  { id: 'modern-grid', idea: 'contemporary corporate identity: strict twelve-column grid, large plain sans headings flush left, one flat brand-colour panel' },
  { id: 'quiet-luxury', idea: 'premium hotel stationery: generous space, fine serif headings, ink on warm white, one muted metallic-looking flat colour used once or twice' },
  { id: 'architect', idea: 'architecture practice folio: asymmetrical columns, small exact captions, lots of air, black, white and one earth tone' },
  { id: 'data-room', idea: 'investor data sheet: key figures in a ruled band, compact tables with aligned decimals, muted slate palette with one signal colour' },
  { id: 'trade-catalogue', idea: 'high-end trade catalogue: even product grid, consistent photo frames, tidy specification lines, one confident colour' },
  { id: 'side-rail', idea: 'a coloured side rail carrying title, date and contents, with a calm wide reading column beside it' },
  { id: 'editorial', idea: 'quality business magazine: a strong headline and standfirst, two-column text, pulled-out figures, one deep accent' },
  { id: 'civic', idea: 'well-made public information design: very clear hierarchy, sturdy sans, two flat colours, simple line icons, nothing decorative' },
  { id: 'letterpress', idea: 'fine print-shop work: centred composed type, a double hairline frame, one ink and one tint on soft white' },
]
export const DIRECTIONS: ReadonlyArray<{ id: string; idea: string }> = [
  { id: 'swiss-grid', idea: 'Swiss poster: strict grid, one huge number or word, flush-left grotesque, one loud flat colour' },
  { id: 'broadsheet', idea: 'newspaper front page: masthead, column rules, a lead story and briefs, ink on newsprint' },
  { id: 'receipt', idea: 'an oversized till receipt: monospace, dotted leaders, perforated edge, totals that land hard' },
  { id: 'chalk', idea: 'hand-lettered specials board: dark slate, chalk colours, drawn borders and little sketches' },
  { id: 'deco', idea: 'art deco: stepped frames, fan shapes, tall display type, two metallic-feeling flats' },
  { id: 'magazine', idea: 'fashion magazine: extreme scale contrast, white space, thin serif, off-centre image or shape' },
  { id: 'blueprint', idea: 'technical drawing: fine lines, callouts, measurements, grid paper, one ink' },
  { id: 'market-label', idea: 'grocer’s price tickets: tilted cards, thick numerals, primary colours, tape and string' },
  { id: 'risograph', idea: 'two-ink risograph: overlapping translucent shapes, grain made with CSS gradients, misregistered type' },
  { id: 'ledger-book', idea: 'old account book: ruled columns, marginal notes, stamp marks, warm paper' },
  { id: 'brutal', idea: 'raw blocks: thick black borders, flat clashing colour, oversized labels, no decoration' },
  { id: 'botanical', idea: 'seed catalogue: drawn leaves and stems in SVG, framed specimens, small caps, soft greens and clay' },
  { id: 'transit', idea: 'metro map and timetable: coloured lines join the sections, stations are the facts' },
  { id: 'seventies', idea: '1970s: rainbow stripes that run through the page, rounded heavy type, mustard, rust and cream' },
  { id: 'gallery', idea: 'exhibition catalogue: numbered plates, wide margins, captions, one quiet accent' },
  { id: 'data-art', idea: 'the figures are the picture: the page is built from one large drawn chart with notes on it' },
  { id: 'tea-tin', idea: 'printed tin label: ornate frame, centred medallion, layered borders, three rich colours' },
  { id: 'night-neon', idea: 'late-night diner: near-black page, thin glowing outlines, one hot and one cool colour' },
]

/** Did the owner ask for something fun, or name a playful style? What they say now outranks what they first asked. Pure. */
export function wantsFun(request: string, now?: string | null): boolean {
  const PRO = /\b(professional|corporate|formal|business[- ]?like|serious|plain|simple|clean|elegant|classy|understated)\b/i
  const FUN = /\bfun\b(?! run)|\b(funky|funny|playful|quirky|crazy|wild|wacky|cheeky|whimsical|creative|colou?rful|eye[- ]?catching|cartoon|comic|doodles?|hand[- ]?(drawn|lettered)|chalk ?boards?|retro|neon|art deco|brutalist|risograph|pop art|graffiti|seventies|groovy|surprise me|for (the )?kids)\b|\b(19)?[5-9]0'?s\b|\bvintage[- ](style|look|feel|design|poster)/i
  const said = (t: string) => (FUN.test(t) ? true : PRO.test(t) ? false : null)
  return said(now ?? '') ?? said(request) ?? false
}

/** Directions not used lately, in an order that changes with the seed. Professional unless the owner asked for fun. Pure. */
export function pickDirections(recent: readonly string[], seed: number, n = 4, fun = false): Array<{ id: string; idea: string }> {
  const all = fun ? DIRECTIONS : PRO_DIRECTIONS
  const fresh = all.filter(d => !recent.some(r => r.toLowerCase().includes(d.id)))
  const pool = fresh.length >= n ? fresh : [...all]
  let s = Math.abs(Math.floor(seed)) % 2147483647 || 1
  const out: typeof pool = [], left = [...pool]
  while (out.length < n && left.length) { s = (s * 48271) % 2147483647; out.push(left.splice(s % left.length, 1)[0]!) }
  return out
}

/* ── the page ─────────────────────────────────────────────────────────────────────────────────── */

const MM = 96 / 25.4
export interface PageSize { width: number; height: number; css: string; words: string; many: boolean }
export function pageSize(spec: Pick<ArtifactSpec, 'layout' | 'size'>): PageSize {
  const mm = (w: number, h: number, words: string, many: boolean): PageSize => ({ width: Math.round(w * MM), height: Math.round(h * MM), css: w + 'mm ' + h + 'mm', words, many })
  if (spec.size && (spec.layout === 'poster' || spec.layout === 'menu')) { const p = sizePx(spec.size); return { ...p, css: p.width + 'px ' + p.height + 'px', words: 'one page of exactly ' + p.width + ' × ' + p.height + ' px', many: false } }
  if (spec.layout === 'deck') return { width: 1280, height: 720, css: '1280px 720px', words: 'slides of exactly 1280 × 720 px, each a <section class="slide">', many: true }
  if (spec.layout === 'poster') return mm(297, 420, 'one A3 page of exactly 1123 × 1587 px', false)
  if (spec.layout === 'dashboard') return mm(297, 210, 'A4 landscape pages, 1123 px wide', true)
  return mm(210, 297, 'A4 pages, 794 px wide and 1123 px high', true)
}

/** No rule in a stylesheet may load anything. */
export function cleanCss(css: string): string {
  return String(css ?? '')
    .replace(/<\/?[a-z!][^>]*>/gi, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/@font-face\s*\{[^}]*\}/gi, '')
    .replace(/url\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi, (m, _q, u: string) => (/^(data:image\/(png|jpe?g|gif|webp|svg\+xml)|#)/i.test(u.trim()) ? m : 'none'))
    .replace(/(expression|-moz-binding|behavior)\s*[:(]/gi, 'x-removed:')
    .replace(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s'")]*/gi, '')
}

const DROP = new Set('script iframe object embed link base form input button textarea select noscript audio video source foreignobject frame frameset portal title template'.split(' '))

function sanitise($: CheerioAPI): void {
  // By name, not by selector: SVG's mixed-case names (foreignObject) slip past a CSS selector.
  $('*').each((_i, el) => { if (DROP.has((el as { name?: string }).name?.toLowerCase() ?? '')) $(el).remove() })
  $('meta[http-equiv]').remove()
  $('*').each((_i, el) => {
    if (el.type !== 'tag' && el.type !== 'style') return
    const a = (el as { attribs?: Record<string, string> }).attribs ?? {}
    for (const k of Object.keys(a)) {
      const v = a[k] ?? ''
      if (/^on/i.test(k) || /^(srcdoc|formaction|action|ping|srcset|http-equiv|background)$/i.test(k)) $(el).removeAttr(k)
      else if (/^(src|href|xlink:href|poster|data)$/i.test(k) && !/^(#|data:image\/(png|jpe?g|gif|webp);)/i.test(v.trim())) $(el).removeAttr(k)
      else if (k === 'style' || /^(fill|stroke|filter|mask|clip-path)$/.test(k)) $(el).attr(k, cleanCss(v))
    }
  })
  $('style').each((_i, el) => { $(el).text(cleanCss($(el).text())) })
}

const digits = (s: string) => s.replace(/[^\d.]/g, '').replace(/\.0+$/, '')
/** Figures the owner said themselves ("20% off", "$5 coffee") are theirs to print. */
export function ownerFigures(words: string): Set<string> {
  return new Set([...String(words ?? '').matchAll(/A?\$\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:%|per\s?cent)/gi)].map(m => digits(m[0])))
}

function cleanText(text: string, own: Set<string>, issues: ArtifactCheckIssue[]): string {
  let t = text
  const a = scrubDietaryClaims(t)
  if (a.removed.length) { t = a.text; for (const r of a.removed) issues.push({ code: 'allergen_claim', detail: 'removed a dietary/allergen claim from the design: "' + r.slice(0, 120) + '"' }) }
  const kept: string[] = []
  const held = own.size ? t.replace(/A?\$\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:%|per\s?cent)/gi, m => (own.has(digits(m)) ? '\u0001' + String.fromCharCode(0xe000 + kept.push(m) - 1) : m)) : t
  const b = scrubModelText(held)
  for (const r of b.removed) issues.push({ code: 'unverified_figure', detail: 'removed a typed figure "' + r + '" from the design' })
  return b.text.replace(/\u0001([\ue000-\uf8ff])/g, (_m, c: string) => kept[c.charCodeAt(0) - 0xe000] ?? '')
}

type Row = Record<string, number | string | null>
const isNum = (u?: string) => u === 'AUD' || u === 'count' || u === 'percent' || u === 'hours'
export function rowsFor(t: LedgerTable, where: string | undefined, limit: string | undefined): Row[] {
  const m = /^\s*([a-z_]+)\s*(!?=)\s*(.*?)\s*$/i.exec(where ?? '')
  const rows = !m ? t.rows : t.rows.filter(r => (String(r[m[1]!] ?? '').trim().toLowerCase() === m[3]!.toLowerCase()) === (m[2] === '='))
  return rows.slice(0, Math.min(400, Math.max(1, Number(limit) || 400)))
}
const cell = (t: LedgerTable, r: Row, k: string): string | null => {
  const c = t.columns.find(x => x.key === k), v = r[k]
  if (!c) return null
  return v === null || v === undefined || v === '' ? (isNum(c.unit) ? UNKNOWN_TEXT : '') : formatValue(v, c.unit)
}

/** A catalogue of full-size photos is a 100 MB file; Unsplash serves a small one when asked. */
export const smallPhoto = (u: string) => (/^https:\/\/images\.unsplash\.com\//.test(u) ? u.split('?')[0] + '?w=480&q=70&auto=format&fit=crop' : u)

export interface BoundDesign { html: string; look: string | null; custom: CustomLook | null; fonts: string[] }

/** The designer's page → a finished page: cleaned, every marker filled from the ledger, sized, locked. Pure. */
export function bindDesign(html: string, spec: ArtifactSpec, ledger: ArtifactLedger, issues: ArtifactCheckIssue[], opts: { brand?: BrandKit | null; ownerWords?: string; now?: Date } = {}): BoundDesign {
  const $ = load(String(html ?? ''))
  sanitise($)
  const own = ownerFigures(opts.ownerWords ?? '')
  const root = $('html').first(), attr = (k: string) => (root.attr(k) ?? $('body').attr(k) ?? '').trim()
  const look = attr('data-look').slice(0, 60) || null
  const fonts = attr('data-fonts').split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(f => (FONTS as readonly string[]).includes(f)).slice(0, 4)
  const hex = (k: string) => { const v = attr(k); return parseHex(v) ? (v.startsWith('#') ? v : '#' + v) : null }
  const paper = hex('data-paper'), ink = hex('data-ink'), primary = hex('data-primary'), accent = hex('data-accent')
  const custom: CustomLook | null = paper && ink && primary ? { paper, ink, primary: (contrastRatio(primary, paper) ?? 0) >= 3 ? primary : ink, accent: accent ?? primary, display: fonts[0] ?? null, body: fonts[1] ?? fonts[0] ?? null } : null

  // The model's own words, before any real value goes in.
  $('body').find('*').addBack().contents().each((_i, n) => {
    if (n.type !== 'text') return
    const el = $(n)
    if (el.closest('style,[data-owner]').length) return
    const was = (n as unknown as { data: string }).data, now = cleanText(was, own, issues)
    if (now !== was) (n as unknown as { data: string }).data = now
  })

  const table = (key: string | undefined, what: string): LedgerTable | null => {
    const t = key ? ledger.tables[key] : undefined
    if (!t) issues.push({ code: 'unknown_key', detail: 'the design asked for ' + what + ' that does not exist: ' + key })
    return t ?? null
  }
  $('[data-each]').each((_i, el) => {
    const box = $(el), t = table(box.attr('data-each'), 'a list')
    if (!t) { box.remove(); return }
    const rows = rowsFor(t, box.attr('data-where'), box.attr('data-limit'))
    if (!rows.length) { issues.push({ code: 'empty_section', detail: t.label + ' has nothing for "' + (box.attr('data-where') ?? 'all') + '"' }); box.remove(); return }
    const max: Record<string, number> = {}
    const top = (k: string) => (max[k] ??= Math.max(0, ...rows.map(r => (typeof r[k] === 'number' ? r[k] as number : 0))))
    const one = box.clone().removeAttr('data-each').removeAttr('data-where').removeAttr('data-limit')
    const made = rows.map((r, i) => {
      const c = one.clone()
      const each = (sel: string, fn: (e: ReturnType<typeof box.find>) => void) => { c.find(sel).addBack(sel).each((_j, e) => { fn($(e) as never) }) }
      each('[data-col]', e => { const v = cell(t, r, e.attr('data-col') ?? ''); if (!v) e.remove(); else { if (v === UNKNOWN_TEXT) e.addClass('unknown'); e.text(v) } })
      each('[data-bar]', e => { const k = e.attr('data-bar') ?? '', v = r[k]; e.attr('style', (e.attr('style') ?? '').replace(/;?\s*$/, ';') + 'width:' + (typeof v === 'number' && top(k) > 0 ? Math.max(1, Math.round((v / top(k)) * 1000) / 10) : 0) + '%') })
      each('[data-index]', e => { e.text(String(i + 1)) })
      each('img[data-photo]', e => { const u = String(r.photo ?? ''); if (/^https:\/\/[^\s"'<>]+$/i.test(u)) { e.attr('src', smallPhoto(u)); e.attr('alt', String(r.product ?? '')) } else e.remove() })
      return $.html(c)
    })
    box.replaceWith(made.join('\n'))
  })
  $('table[data-table]').each((_i, el) => {
    const box = $(el), t = table(box.attr('data-table'), 'a table')
    if (!t) { box.remove(); return }
    const rows = rowsFor(t, box.attr('data-where'), box.attr('data-limit'))
    const want = (box.attr('data-columns') ?? '').split(',').map(s => s.trim()).filter(Boolean)
    // A column nobody has filled in is left out rather than printed as a stripe of blanks.
    const cols = (want.length ? want.map(k => t.columns.find(c => c.key === k)).filter((c): c is LedgerTable['columns'][number] => !!c) : t.columns.filter(c => c.key !== 'photo')).filter(c => rows.some(r => r[c.key] !== null && r[c.key] !== undefined && r[c.key] !== ''))
    if (!rows.length || !cols.length) { issues.push({ code: 'empty_section', detail: t.label + ' has no rows' }); box.remove(); return }
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    box.html('<thead><tr>' + cols.map(c => '<th' + (isNum(c.unit) ? ' class="n"' : '') + '>' + esc(c.label) + '</th>').join('') + '</tr></thead><tbody>'
      + rows.map(r => '<tr>' + cols.map(c => { const v = cell(t, r, c.key) ?? ''; const k = (isNum(c.unit) ? 'n' : '') + (v === UNKNOWN_TEXT ? ' unknown' : ''); return '<td' + (k ? ' class="' + k.trim() + '"' : '') + '>' + esc(v) + '</td>' }).join('') + '</tr>').join('') + '</tbody>')
  })
  $('[data-fig]').each((_i, el) => {
    const e = $(el), k = e.attr('data-fig') ?? '', f = ledger.figures[k]
    if (!f) { issues.push({ code: 'unknown_key', detail: 'the design referenced a figure that does not exist: ' + k }); e.addClass('unknown').text(UNKNOWN_TEXT); return }
    if (f.value === null) { issues.push({ code: 'unknown_figure', detail: f.label + ' is unknown (no verified figure)' }); e.addClass('unknown') }
    e.text(formatFigure(f))
  })
  const palette = resolvePalette({ ...spec.theme, custom: custom ?? undefined }).palette
  const charts = spec.blocks.concat((spec.slides ?? []).flatMap(s => s.blocks)).filter((b): b is Extract<SpecBlock, { type: 'chart' }> => b.type === 'chart')
  $('[data-chart]').each((_i, el) => {
    const e = $(el), b = charts[Number(e.attr('data-chart'))], input = b ? resolveChart(ledger, b) : null
    const w = Math.min(1600, Math.max(200, Number(e.attr('data-w')) || 640)), h = Math.min(1200, Math.max(120, Number(e.attr('data-h')) || 280))
    const svg = input ? renderChartSvg(input, palette, { width: w, height: h }) : null
    if (!svg) { issues.push({ code: 'empty_section', detail: 'a chart had nothing to plot' }); e.remove(); return }
    e.html(svg.replace(/^<svg /, '<svg style="display:block;width:100%;height:auto" viewBox="0 0 ' + w + ' ' + h + '" ').replace(/(viewBox="[^"]*")([^>]*)\sviewBox="[^"]*"/, '$1$2'))
  })
  $('[data-logo]').each((_i, el) => {
    const e = $(el), b = opts.brand
    if (b?.logoUrl) { const img = $('<img>').attr('src', b.logoUrl).attr('alt', b.name ?? 'Logo').attr('style', 'max-width:100%;max-height:100%;object-fit:contain'); if (el.tagName === 'img') { e.attr('src', b.logoUrl); e.attr('alt', b.name ?? 'Logo') } else e.empty().append(img) }
    else if (b?.logoEmoji && el.tagName !== 'img') e.text(b.logoEmoji)
    else e.remove()
  })
  $('[data-date]').text(todayAu(ledger.tz ?? undefined, opts.now))

  const size = pageSize(spec)
  const hosts = new Set<string>()
  $('img[src^="https:"]').each((_i, el) => { try { hosts.add(new URL($(el).attr('src')!).origin) } catch { $(el).remove() } })
  const lock = "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data: " + [...hosts].join(' ') + "; base-uri 'none'; form-action 'none'"
  root.attr('lang', 'en-AU').attr('data-page-w', String(size.width)).attr('data-page-h', String(size.height))
  // First in <head>, so the lock is in force before anything after it is read.
  $('meta[charset],meta[name=viewport]').remove()
  $('head').prepend('<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + lock.replace(/"/g, '&quot;') + '"><meta name="viewport" content="width=' + size.width + '"><title>' + spec.title.replace(/\{\{[^}]*\}\}/g, '').replace(/[<>&]/g, '') + '</title>' + fontLink(fonts))
  $('head').append('<style>html{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;width:' + size.width + 'px;overflow-wrap:break-word;overflow-x:clip}.n{text-align:right;font-variant-numeric:tabular-nums}.slide{break-after:page;overflow:hidden;box-sizing:border-box;width:1280px;height:720px;position:relative}.slide:last-of-type{break-after:auto}@page{size:' + size.css + (size.many && spec.layout !== 'deck' ? ';margin:13mm 0' : ';margin:0') + (paper ? ';background:' + paper : '') + '}@page:first{margin-top:0}</style>')
  return { html: '<!DOCTYPE html>' + $.html(root), look, custom, fonts }
}

/** What the designer is told about the records: names, shapes and lengths. Never an amount, and never a row. Pure. */
export function designCatalogue(ledger: ArtifactLedger): string {
  const lines = ['FIGURES (data-fig):']
  for (const f of Object.values(ledger.figures)) lines.push('- ' + f.key + ' — ' + f.label + (f.value === null ? ' (not known: prints "unknown")' : f.unit === 'AUD' ? ' ($)' : f.unit === 'percent' ? ' (%)' : ''))
  lines.push('', 'TABLES (data-each, data-table):')
  for (const t of Object.values(ledger.tables)) {
    lines.push('- ' + t.key + ' — ' + t.label + ' · ' + t.rows.length + ' rows')
    for (const c of t.columns) {
      const have = t.rows.filter(r => r[c.key] !== null && r[c.key] !== undefined && r[c.key] !== '')
      if (have.length) lines.push('    ' + c.key + ' (' + c.unit + ')' + (have.length < t.rows.length ? ', filled in on ' + have.length : '') + (c.unit === 'text' ? ', longest ' + Math.max(...have.map(r => String(r[c.key]).length)) + ' characters' : ''))
    }
    if (t.columns.some(c => c.key === 'category')) { const n = new Map<string, number>(); for (const r of t.rows) n.set(String(r.category ?? ''), (n.get(String(r.category ?? '')) ?? 0) + 1); lines.push('    rows per category: ' + [...n].map(([k, v]) => (k || '(no category: data-where="category=")') + ' ' + v).join(', ')) }
    const shots = t.rows.filter(r => r.photo).length
    if (shots) lines.push('    data-photo: ' + shots + ' of ' + t.rows.length + ' rows have a photo')
  }
  return lines.join('\n')
}

/* ── changes ──────────────────────────────────────────────────────────────────────────────────── */

const squash = (s: string) => s.replace(/\s+/g, '')

/**
 * The owner tapped words and typed new ones: put exactly those words there, with no model. Null when the words hold a
 * live figure or are not in the page (they came from the records). The new words are marked as the owner's own. Pure.
 */
export function swapWords(html: string, from: string, to: string): string | null {
  const want = squash(from)
  if (!want || !to.trim()) return null
  const $ = load(html)
  const hits = $('body').find('*').filter((_i, el) => el.type === 'tag' && !$(el).is('style,script') && squash($(el).text()) === want)
  if (!hits.length) return null
  // The innermost element holding just these words.
  const el = hits.filter((_i, e) => !$(e).children().toArray().some(c => squash($(c).text()) === want)).first()
  const live = '[data-fig],[data-each],[data-col],[data-table],[data-chart],[data-date]'
  if (!el.length || el.is(live) || el.find(live).length || el.closest('[data-each],table[data-table]').length) return null
  el.text(to.trim()).attr('data-owner', '1')
  return $.html()
}

/** Did these words come from the owner's records rather than from the page's own text? Pure. */
export function fromRecords(ledger: ArtifactLedger, words: string): boolean {
  const w = squash(words).toLowerCase()
  if (!w) return false
  for (const f of Object.values(ledger.figures)) if (squash(formatFigure(f)).toLowerCase() === w) return true
  for (const t of Object.values(ledger.tables)) for (const r of t.rows) for (const c of t.columns) { const v = r[c.key]; if (v !== null && v !== undefined && squash(formatValue(v, c.unit)).toLowerCase() === w) return true }
  return false
}

export interface DesignPatch { edits: Array<{ find: string; replace: string }>; css: string }
export function readPatch(raw: unknown): DesignPatch {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const edits = (Array.isArray(o.edits) ? o.edits : []).filter((e): e is { find: string; replace: string } => !!e && typeof e === 'object' && typeof (e as { find?: unknown }).find === 'string' && typeof (e as { replace?: unknown }).replace === 'string' && !!(e as { find: string }).find).slice(0, 30)
  return { edits, css: typeof o.css === 'string' ? o.css.slice(0, 20_000) : '' }
}
/** Apply a patch to the page source. `applied` counts what really landed, so a change that hit nothing is never called done. Pure. */
export function applyPatch(html: string, p: DesignPatch): { html: string; applied: number; missed: number } {
  let out = html, applied = 0, missed = 0
  for (const e of p.edits) { const i = out.indexOf(e.find); if (i < 0) { missed++; continue } out = out.slice(0, i) + e.replace + out.slice(i + e.find.length); applied++ }
  const css = cleanCss(p.css).trim()
  if (css) { const tag = '<style>' + css + '</style>'; out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, () => tag + '</body>') : out + tag; applied++ }
  return { html: out, applied, missed }
}

/** The same words changed in the plan the Word, PowerPoint and Excel files are made from. Pure. */
export function swapInSpec(spec: ArtifactSpec, from: string, to: string): { spec: ArtifactSpec; hits: number } {
  let hits = 0
  const want = squash(from)
  const walk = (v: unknown): unknown => typeof v === 'string' ? (squash(v) === want ? (hits++, to.trim()) : v) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /^(type|kind|layout|table|x|y|chart|palette|figures|columns|category|size)$/.test(k) ? x : walk(x)])) : v
  return { spec: walk(spec) as ArtifactSpec, hits }
}

/** "Give it a different look" is a new design, not a tweak to this one. */
export const wantsNewLook = (s: string) => /\b(re-?design|(new|different|another|fresh|other|completely\s+\w+)\s+(design|look|style|layout)|start (again|over)|from scratch|more creative|don'?t like (it|this|the (design|look|style)))\b/i.test(s)
