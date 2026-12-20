// FIX-ROUND-5 P5 (phone audit 4, U1 — major) — what a page-insight card may show.
//
// The Cash flow card printed "…so the first sale can be rung up. **Do that now: add your products at
// ariaos.site/menu/my" — three faults in one line:
//   1. the reply was cut at the token cap mid-word (max_tokens 80);
//   2. the unclosed ** survived the paired-only markdown strip;
//   3. the model wrote a URL — the PUBLIC shop page — as the place to add products.
// Every insight now goes through finishInsight(): plain text, only COMPLETE sentences, and no sentence
// that carries a model-written URL or app path. The card's "Take action" link comes from the route's
// own `link` through insightAction() — a real app route — never from the model's text.

import { stripMarkdownToPlainText } from './markdown-lite'
import { PAGE_TITLES } from '@/lib/ui/page-titles'

/**
 * A sentence ends at . ! ? (optionally followed by a closing quote/bracket) and then a space or the end.
 * A . ! ? NOT followed by a space ("A$4.20", "ariaos.site") is inside the sentence, not its end.
 */
const SENTENCE = /(?:[^.!?]|[.!?](?=[^\s.!?"'”’)\]]))*[.!?]+["'”’)\]]*(?=\s|$)/g

/** A model-written link: a scheme, a www., a bare domain with a path, or an app path like /pos/products. */
const URLISH = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(?:site|com|au|io|app|net|org)\b|(?:^|\s)\/[a-z][a-z0-9-]*\/)/i

/** Split into sentences; text after the last terminator (an unfinished sentence) is NOT returned. */
export function completeSentences(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(SENTENCE)) {
    const s = m[0].trim()
    if (s && /[a-z0-9]/i.test(s)) out.push(s)
  }
  return out
}

/**
 * Raw model text → what the card shows, or null when nothing honest is left. A reply cut at the token
 * cap ends in an unfinished sentence, which completeSentences() never returns — whether or not the
 * provider flagged the cut.
 */
export function finishInsight(raw: string | null | undefined): string | null {
  if (!raw) return null
  const plain = stripMarkdownToPlainText(raw.trim())
  if (!plain) return null
  const sentences = completeSentences(plain).filter(s => !URLISH.test(s))
  const text = sentences.join(' ').trim()
  return text || null
}

/**
 * FIX-ROUND-6 P3 — an SMS draft is either whole or refused. Never a cut-off message.
 *
 * The sms-draft route used to `text.slice(0, 140)`, which cut a long draft mid-word, and a reply cut at
 * the token cap went out as written. Returns the draft only when the model finished (`stop_reason` is
 * not 'max_tokens'), it fits `maxChars` as written, and it ends in a complete sentence; otherwise null,
 * and the caller refuses. Wording is untouched — this only decides whether the draft is whole.
 */
export function finishSms(raw: string | null | undefined, maxChars: number, stopReason?: string | null): string | null {
  if (stopReason === 'max_tokens') return null
  const text = (raw ?? '').trim().replace(/^["“']+|["”']+$/g, '').trim()
  if (!text || text.length > maxChars) return null
  const sentences = completeSentences(text)
  if (sentences.length === 0) return null
  // the whole draft must be complete sentences — no unfinished tail after the last terminator
  const covered = sentences.join(' ').replace(/\s+/g, ' ')
  return covered === text.replace(/\s+/g, ' ') ? text : null
}

// FIX-ROUND-7 P1 (phone audit 5, V10) — the Cash flow card read "…Add your products in Aria now at
// Products (/pos/products) so the till is ready to ring." The path survived finishInsight because URLISH
// only catches a path after whitespace, and it printed as plain text that reads like code. A parenthesised
// in-app route is now lifted OUT of the sentence and becomes the card's real link (the route's `link`,
// rendered by insightAction as "Take action →"). Only routes that exist are lifted; the sentence is kept.

/** In-app routes an insight may point at: every titled owner page plus the POS pages owners act on. */
export const INSIGHT_LINK_ROUTES: ReadonlySet<string> = new Set([
  ...Object.keys(PAGE_TITLES),
  '/pos', '/pos/products', '/pos/terminal', '/pos/import', '/pos/customers', '/pos/loyalty', '/pos/promotions',
  '/pos/reports', '/pos/settings', '/pos/close', '/pos/end-of-day', '/pos/sales-history',
])

const PAREN_PATH = /\s*\((\/[a-z][a-z0-9-]*(?:\/[a-z0-9-]+)*)\/?\)/gi

/** Text with parenthesised in-app routes removed, and the first KNOWN route among them (or null). */
export function liftInsightPath(text: string | null | undefined): { text: string | null; path: string | null } {
  if (!text) return { text: text ?? null, path: null }
  let path: string | null = null
  const out = text.replace(PAREN_PATH, (all, p: string) => {
    const route = p.toLowerCase()
    if (!INSIGHT_LINK_ROUTES.has(route)) return all
    if (!path) path = route
    return ''
  }).replace(/\s+([.,;!?])/g, '$1').replace(/\s{2,}/g, ' ').trim()
  return { text: out || null, path }
}

/**
 * The card's final insight + link. A route lifted from the text replaces the route's own link only when
 * that link is the page the card already sits on (or missing) — a specific destination the route chose
 * is never overridden.
 */
export function withInsightLink<T extends { insight?: string | null; link?: string }>(r: T, pagePath: string | null): T {
  const { text, path } = liftInsightPath(r.insight ?? null)
  if (!path) return r
  const selfOrNone = !r.link || (pagePath != null && r.link.split(/[?#]/)[0].replace(/\/+$/, '') === pagePath.replace(/\/+$/, ''))
  return { ...r, insight: text, link: selfOrNone ? path : r.link }
}
