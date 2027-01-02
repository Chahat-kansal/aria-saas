/**
 * V16 — what an owner's own website says about the shop: name, phone, hours, address and priced items. PURE: page text in, facts to confirm out.
 * It reads the structured data shops publish for search engines first, then plain patterns. No model sees the page, so nothing written on it can tell
 * Aria to do anything: it is only ever shown to the owner as text, and nothing is used until they say so. Diet and allergen words are never taken as facts.
 */
import * as cheerio from 'cheerio'
import type { EditorDay } from '@/lib/trading-hours'

export interface SiteItem { name: string; price: string; category: string }
export interface SiteFacts {
  name: string | null; phone: string | null; address: { line1: string; suburb: string; state: string; postcode: string } | null
  /** Only the days the site gives. */ hours: EditorDay[]; items: SiteItem[]; /** Named with no price, so left out. */ no_price: number
  /** What was looked for and not found, in the owner's words. */ missing: string[]
}
export const MOST_ITEMS = 150
type Node = Record<string, unknown>
const STATES = 'NSW|VIC|QLD|WA|SA|TAS|ACT|NT', FULL: Record<string, string> = { 'new south wales': 'NSW', victoria: 'VIC', queensland: 'QLD', 'western australia': 'WA', 'south australia': 'SA', tasmania: 'TAS', 'australian capital territory': 'ACT', 'northern territory': 'NT' }
const DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], D = '(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?', two = (n: number) => String(n).padStart(2, '0')
const text = (v: unknown, most = 120): string => (typeof v === 'string' || typeof v === 'number' ? cheerio.load(String(v)).text().replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : ''), arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v])
const dayNo = (s: string) => DAY.indexOf(s.toLowerCase().replace(/^.*\//, '').slice(0, 3)), typesOf = (n: Node) => arr(n['@type']).map(t => String(t).replace(/^.*\//, ''))

/** '7am', '7.30 pm', '19:00', '7' beside a pm. null = not a time. */
function clock(raw: string, half?: string): string | null {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*([ap])?\.?m?\.?$/i.exec(raw.trim()); if (!m) return null
  let h = +m[1]; const min = +(m[2] ?? 0), ap = (m[3] ?? half ?? '').toLowerCase(); if (h > 24 || min > 59 || (ap && h > 12)) return null
  if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0
  return `${two(h % 24)}:${two(min)}`
}
const daysBetween = (a: string, b?: string): number[] => { const x = dayNo(a), y = b ? dayNo(b) : x; if (x < 0 || y < 0) return []; const out = [x]; for (let i = x; i !== y; ) { i = (i + 1) % 7; out.push(i) } return out }
/** "Mon - Fri 7am - 3pm, Sat 8am to 2pm, Sunday closed". Two spans in one day are not guessed at: that day is left out. */
export function hoursFromText(t: string): EditorDay[] {
  const s = t.replace(/[–—−]/g, '-').replace(/\bmidday\b|\bnoon\b/gi, '12pm').replace(/\bmidnight\b/gi, '12am').replace(/\b(daily|7 days(?: a week)?|every ?day)\b/gi, 'Mon - Sun'), got = new Map<number, EditorDay | null>()
  const T = '\\d{1,2}(?:[:.]\\d{2})?\\s*(?:[ap]\\.?m\\b\\.?)?', re = new RegExp(`\\b(${D})(?:\\s*(-|to|through|&|and|,)\\s*(${D}))?\\s*:?\\s*(?:(closed)\\b|(${T})\\s*(?:-|to|until|till)\\s*(${T}))(\\s*(?:,|&|and)\\s*${T}\\s*(?:-|to)\\s*${T})?`, 'gi')
  for (const m of s.matchAll(re)) {
    const days = m[3] && /^(&|and|,)$/i.test(m[2]) ? [dayNo(m[1]), dayNo(m[3])] : daysBetween(m[1], m[3]), end = m[6] ? /([ap])\.?m/i.exec(m[6])?.[1] : undefined, start = m[5] ? /([ap])\.?m/i.exec(m[5])?.[1] : undefined
    // "9 - 5pm" and "9 - 5" name no morning: with nothing to go by, it is left out.
    if (!m[4] && !start && !/[:.]\d{2}/.test(m[5]) && !end) continue
    const open = m[4] ? '' : clock(m[5], start ?? (end?.toLowerCase() === 'p' && parseInt(m[5]) < Math.min(7, parseInt(m[6])) ? 'p' : 'a')), close = m[4] ? '' : clock(m[6], end ?? 'p')
    for (const d of days) if (d >= 0) got.set(d, m[7] || open === null || close === null ? null : got.has(d) && JSON.stringify(got.get(d)) !== JSON.stringify({ day_of_week: d, is_closed: !!m[4], open, close }) ? null : { day_of_week: d, is_closed: !!m[4], open, close })
  }
  return [...got.values()].filter((x): x is EditorDay => !!x).sort((a, b) => a.day_of_week - b.day_of_week)
}
function hoursFromNode(n: Node): EditorDay[] {
  const spans = new Map<number, Array<[string, string]>>()
  for (const o of arr(n.openingHoursSpecification) as Node[]) { if (!o || typeof o !== 'object' || o.validFrom || o.validThrough) continue; const a = clock(text(o.opens).slice(0, 5)), b = clock(text(o.closes).slice(0, 5)); for (const d of arr(o.dayOfWeek)) { const i = dayNo(typeof d === 'object' ? String((d as Node)['@id'] ?? (d as Node).name ?? '') : String(d)); if (i >= 0 && a && b) spans.set(i, [...(spans.get(i) ?? []), [a, b]]) } }
  for (const s of arr(n.openingHours)) for (const m of String(s).matchAll(/\b((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:[,-](?:Mo|Tu|We|Th|Fr|Sa|Su))*)\s+(\d{2}:\d{2})-(\d{2}:\d{2})/g)) for (const part of m[1].split(',')) { const [a, b] = part.split('-'), full = (x: string) => DAY.find(d => d.startsWith(x.toLowerCase()))!; for (const d of daysBetween(full(a), b && full(b))) spans.set(d, [...(spans.get(d) ?? []), [m[2], m[3]]]) }
  // 00:00 to 00:00 is how sites write "closed" and also "all day": not guessed at.
  return [...spans].filter(([, s]) => s.length === 1 && s[0][0] !== s[0][1]).map(([d, [[open, close]]]) => ({ day_of_week: d, is_closed: false, open, close })).sort((a, b) => a.day_of_week - b.day_of_week)
}
function addressFromNode(v: unknown): SiteFacts['address'] {
  const a = arr(v)[0] as Node | string | undefined; if (!a) return null
  if (typeof a === 'string') return addressFromText(text(a, 200))
  const st = text(a.addressRegion), state = new RegExp(`^(${STATES})$`, 'i').test(st) ? st.toUpperCase() : FULL[st.toLowerCase()] ?? '', line1 = text(a.streetAddress), suburb = text(a.addressLocality), postcode = /^\d{4}$/.test(text(a.postalCode)) ? text(a.postalCode) : ''
  return line1 || suburb ? { line1, suburb, state, postcode } : null
}
export function addressFromText(t: string): SiteFacts['address'] {
  const m = new RegExp(`((?:(?:[Ss]hop|[Uu]nit|[Ss]uite|[Ll]evel|[Ll]ot)\\s*\\w+[,/ ]+)?\\d+[a-z]?(?:\\s*[-/]\\s*\\d+[a-z]?)?\\s+[A-Z][\\w'’.]*(?:\\s+[A-Z][\\w'’.]*){0,3}\\s+(?:St|Street|Rd|Road|Ave|Avenue|Ln|Lane|Dr|Drive|Pde|Parade|Hwy|Highway|Pl|Place|Ct|Court|Cres|Crescent|Blvd|Boulevard|Tce|Terrace|Way|Sq|Square|Walk|Esplanade|Cct|Circuit)\\b\\.?)[,\\s]+([A-Z][A-Za-z'’ -]{2,40}?)[,\\s]+(${STATES})[,\\s]+(\\d{4})\\b`).exec(t)
  return m ? { line1: m[1].trim(), suburb: m[2].trim(), state: m[3], postcode: m[4] } : null
}
const phoneOf = (v: unknown): string | null => { const s = text(v, 40).replace(/^tel:/i, ''), n = s.replace(/\D/g, ''); return n.length >= 8 && n.length <= 13 && /^[+\d()\s.-]+$/.test(s) ? s.trim() : null }
const priceOf = (v: unknown): string | null => { const n = Number(text(v, 20).replace(/^(A?\$|AUD)\s*/i, '')); return Number.isFinite(n) && n > 0 && n < 10_000 ? n.toFixed(2) : null }
const SHOP = /Business|Restaurant|Store|Cafe|CafeOrCoffeeShop|Bakery|BarOrPub|FoodEstablishment|Winery|Brewery|Organization$|Shop/, YES_ITEM = /^(MenuItem|Product)$/

/** One page. `more` = same-site pages that look like they hold the rest. */
export function readSite(html: string, base: string): { facts: SiteFacts; more: string[] } {
  const $ = cheerio.load(html), nodes: Array<{ n: Node; section: string }> = []; let seen = 0
  const walk = (v: unknown, section: string, deep: number) => { if (!v || typeof v !== 'object' || deep > 12 || ++seen > 5000) return; if (Array.isArray(v)) { v.forEach(x => walk(x, section, deep + 1)); return } const n = v as Node, sec = typesOf(n).includes('MenuSection') ? text(n.name, 60) : section; if (n['@type']) nodes.push({ n, section: sec }); for (const [k, x] of Object.entries(n)) if (k !== '@type' && typeof x === 'object') walk(x, sec, deep + 1) }
  $('script[type="application/ld+json"]').each((_, el) => { try { walk(JSON.parse($(el).text()), '', 0) } catch { /* a site's own broken data is skipped */ } })
  const shops = nodes.filter(x => typesOf(x.n).some(t => SHOP.test(t))).map(x => x.n), first = <T,>(f: (n: Node) => T | null): T | null => { for (const n of shops) { const v = f(n); if (v) return v } return null }
  const site = text($('meta[property="og:site_name"]').attr('content')), tel = phoneOf($('a[href^="tel:"]').first().attr('href')), links = new Map<string, number>()
  $('a[href]').each((_, el) => { try { const u = new URL($(el).attr('href')!, base), words = ($(el).text() + ' ' + u.pathname).toLowerCase(), rank = /\b(menus?|food|eat|drinks?)\b/.test(words) ? 1 : /\b(contact|visit|find us|hours|location|about)\b/.test(words) ? 2 : 0; u.hash = ''; if (rank && u.origin === new URL(base).origin && u.href !== base && !/\.(pdf|jpe?g|png|docx?)$/i.test(u.pathname) && !links.has(u.href)) links.set(u.href, rank) } catch { /* not a link */ } })
  $('script, style, noscript, iframe, template, svg, [hidden], [aria-hidden="true"]').remove(); $('br').replaceWith(' \n '); $('p, div, li, tr, td, th, dt, dd, h1, h2, h3, h4, h5, h6, span, section, footer, header, address, a, button').each((_, el) => { $(el).prepend(' ').append(' ') })
  const body = $('body').text().replace(/[ \t\u00a0]+/g, ' ').slice(0, 200_000), flat = body.replace(/\s+/g, ' '), items = new Map<string, SiteItem>(); let no_price = 0
  const put = (name: string, price: string | null, category: string) => { if (name.length < 2 || name.length > 80) return; if (!price) { no_price++; return } if (items.size < MOST_ITEMS && !items.has(name.toLowerCase())) items.set(name.toLowerCase(), { name, price, category }) }
  for (const { n, section } of nodes) if (typesOf(n).some(t => YES_ITEM.test(t))) { const o = arr(n.offers)[0] as Node | undefined; put(text(n.name, 81), priceOf(o?.price ?? (o?.priceSpecification as Node | undefined)?.price ?? o?.lowPrice ?? n.price), section) }
  // "Flat white $4.50" on a line of its own.
  if (!items.size) { let under = ''; $('h2, h3, h4, li, tr, p, div').each((_, el) => { const t = $(el).text().replace(/\s+/g, ' ').trim(); if (/^h/i.test(el.tagName)) { if (t && t.length < 40 && !/\$/.test(t)) under = t; if (!/\$/.test(t)) return } if (t.length > 160 || (t.match(/\$/g) ?? []).length !== 1) return; const m = /^(.{2,80}?)[\s.·|:-]*\$\s?(\d{1,4}(?:\.\d{1,2})?)\b(?!\s*(?:off|million|k\b))/i.exec(t); if (m && /[a-z]{2}/i.test(m[1]) && !/\b(over|under|from|spend|save|deliver\w*|minimum|order|voucher|gift|per (person|head)|deposit|surcharge|fee)\b/i.test(m[1])) put(m[1].trim(), priceOf(m[2]), under) }) }
  const name = first(n => text(n.name, 80) || null) ?? (site || null), said = first(n => { const h = hoursFromNode(n); return h.length ? h : null }), facts: SiteFacts = { name, phone: first(n => phoneOf(n.telephone)) ?? tel, address: first(n => addressFromNode(n.address)) ?? addressFromText(flat), hours: said ?? hoursFromText(flat), items: [...items.values()], no_price, missing: [] }
  facts.missing = missingFrom(facts)
  return { facts, more: [...links].sort((a, b) => a[1] - b[1]).map(l => l[0]) }
}
const missingFrom = (f: SiteFacts): string[] => [f.name ? '' : 'the shop’s name', f.phone ? '' : 'a phone number', f.address ? '' : 'the address', f.hours.length ? '' : 'opening hours', f.items.length ? '' : 'items with prices'].filter(Boolean)
/** The first page wins; a later one only fills what is still missing. */
export function joinFacts(a: SiteFacts, b: SiteFacts): SiteFacts {
  const f: SiteFacts = { name: a.name ?? b.name, phone: a.phone ?? b.phone, address: a.address ?? b.address, hours: a.hours.length ? a.hours : b.hours, items: a.items.length >= b.items.length ? a.items : b.items, no_price: a.no_price + b.no_price, missing: [] }
  return { ...f, missing: missingFrom(f) }
}
