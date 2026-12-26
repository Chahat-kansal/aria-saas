/**
 * TYPE-OVER — words the owner types over a finished page are theirs, wherever the old words came from: the page's own
 * text, a figure, a product name, a row number. Placed by code at the exact spot tapped, with no model call.
 *
 * Words that came from the records are filled in again each time the page is rebuilt, so what was typed over them is
 * kept in the plan (`spec.typed`) and put back after every rebuild.
 */
import { load, type CheerioAPI } from 'cheerio'
import type { TypedOver } from '../types'

const squash = (s: string) => s.replace(/\s+/g, '')

/** The innermost elements holding exactly these words, in page order. PageFrame.tsx counts them the same way. */
function places($: CheerioAPI, words: string) {
  const want = squash(words)
  const same = $('body').find('*').filter((_i, el) => el.type === 'tag' && squash($(el).text()) === want)
  return want ? same.filter((_i, el) => !$(el).children().toArray().some(c => c.type === 'tag' && squash($(c).text()) === want)) : same.slice(0, 0)
}

/** Put the owner's words over the nth place that reads `was`. Null when the page does not hold those words. Pure. */
export function typeOver(html: string, was: string, text: string, nth = 0): { html: string; typed: TypedOver } | null {
  if (!text.trim()) return null
  const $ = load(html), hits = places($, was)
  if (!hits.length) return null
  const at = nth >= 0 && nth < hits.length ? nth : 0
  hits.eq(at).text(text.trim()).attr('data-owner', '1').removeClass('unknown')
  return { html: $.html(), typed: { was: was.trim(), nth: at, of: hits.length, text: text.trim() } }
}

/** After a rebuild: put back what was typed. Something is `lost` when the words under it are gone or can no longer be told apart. Pure. */
export function reapplyTyped(html: string, typed: readonly TypedOver[] | undefined): { html: string; kept: TypedOver[]; lost: TypedOver[] } {
  const kept: TypedOver[] = [], lost: TypedOver[] = []
  if (!typed?.length) return { html, kept, lost }
  const $ = load(html)
  for (const t of typed) {
    const hits = places($, t.was)
    if (hits.length !== t.of && hits.length !== 1) { lost.push(t); continue }
    hits.eq(hits.length === 1 ? 0 : t.nth).text(t.text).attr('data-owner', '1').removeClass('unknown')
    kept.push(t)
  }
  return { html: kept.length ? $.html() : html, kept, lost }
}

/** Where the tapped words sit, as opening tags only: figures are blank in the page source, so the words alone cannot be found there. Pure. */
export function whereInPage(html: string, words: string, nth = 0): string | null {
  const $ = load(html), hits = places($, words)
  if (!hits.length) return null
  const el = hits.eq(nth < hits.length ? nth : 0)
  return [...el.parents().toArray().slice(0, 3).reverse(), el.get(0)!].filter(e => e.type === 'tag' && !/^(html|body)$/.test((e as { name: string }).name)).map(e => {
    const a = (e as unknown as { attribs: Record<string, string> }).attribs
    return '<' + (e as { name: string }).name + Object.keys(a).filter(k => k === 'class' || k === 'id' || k.startsWith('data-')).map(k => ' ' + k + '="' + a[k] + '"').join('') + '>'
  }).join(' ')
}

/** "Change Brownie to Fudge brownie": plain new words for words that are on the page once. Anything else is a design wish. Pure. */
export function plainSwap(instruction: string, html: string): { find: string; text: string } | null {
  const m = /^\s*(?:please\s+)?(?:change|replace|rename)\s+(?:the\s+words?\s+)?(["“']?)(.{1,300}?)["”']?\s+(?:to|with)\s+(["“']?)([^\n]{1,300}?)["”']?\s*$/i.exec(instruction)
  if (!m || (!m[3] && !/^[A-Z0-9$]/.test(m[4]!))) return null
  return places(load(html), m[2]!).length === 1 ? { find: m[2]!, text: m[4]! } : null
}
