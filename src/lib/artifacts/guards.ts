// BRAIN-8 — the deterministic checks. Pure; no I/O. These run BEFORE any vision critique and their
// verdict is final: a model can judge layout, never numbers.
//
// 1. scrubModelText — model prose may not carry a typed money or percentage figure. Each one is
//    replaced by the word "unknown" and reported (GROUNDING-TEETH: an honest unknown beats a
//    plausible number). Figures reach the page only through `{{fig:key}}` / structural keys.
// 2. scrubDietaryClaims — ALLERGEN HARD RULE: model text may not make an allergen or dietary-safety
//    claim. A sentence that does is removed and reported. Structured owner fields (pos_products.
//    allergens) are rendered by code, outside this filter.
// 3. checkRenderedText — the visible text of the rendered page: no raw tokens (undefined, null, NaN,
//    [BRACKETS], {{…}}), and every money/percent figure on the page is one the ledger holds.

import { extractAnswerFigures, matchesAny } from '@/lib/aria/evidence/number-matcher'
import { FIG_RE } from './spec'
import type { ArtifactCheckIssue, ArtifactLedger } from './types'
import { UNKNOWN_TEXT } from './design/format'

// Money ($12, A$1,200.50, $3k) and percentages (12%, 4.5 %). Plain numbers (years, times, phone
// numbers, "7 days") are allowed: they are not business figures.
const TYPED_FIGURE_RE = /(?:A?\$\s?-?\d[\d,]*(?:\.\d+)?(?:\s?[kKmM]\b)?)|(?:-?\d[\d,]*(?:\.\d+)?\s?(?:%|per\s?cent\b|percent\b))/g

export function scrubModelText(text: string): { text: string; removed: string[] } {
  const removed: string[] = []
  // Protect placeholders, scrub, restore.
  const holds: string[] = []
  const protectedText = String(text ?? '').replace(FIG_RE, m => { holds.push(m); return '\u0000' + (holds.length - 1) + '\u0000' })
  const scrubbed = protectedText.replace(TYPED_FIGURE_RE, m => { removed.push(m.trim()); return UNKNOWN_TEXT })
  return { text: scrubbed.replace(/\u0000(\d+)\u0000/g, (_m, i) => holds[Number(i)]!), removed }
}

const DIETARY_RE = /\b(gluten[- ]?free|dairy[- ]?free|nut[- ]?free|peanut[- ]?free|allergen|allergy|allergies|coeliac|celiac|lactose[- ]?free|egg[- ]?free|soy[- ]?free|vegan|vegetarian|halal|kosher|safe for|contains no|free from|may contain)\b/i

export function scrubDietaryClaims(text: string): { text: string; removed: string[] } {
  const removed: string[] = []
  const sentences = String(text ?? '').split(/(?<=[.!?])\s+/)
  const kept = sentences.filter(s => { if (DIETARY_RE.test(s)) { removed.push(s.trim()); return false } return true })
  return { text: kept.join(' ').trim(), removed }
}

/** Both scrubs, in order. The result is what a template is allowed to print. */
export function cleanModelText(text: string, issues: ArtifactCheckIssue[]): string {
  const a = scrubDietaryClaims(text)
  for (const r of a.removed) issues.push({ code: 'allergen_claim', detail: 'removed a dietary/allergen claim the model wrote: "' + r.slice(0, 120) + '"' })
  const b = scrubModelText(a.text)
  for (const r of b.removed) issues.push({ code: 'unverified_figure', detail: 'removed a typed figure "' + r + '" — figures come only from the ledger' })
  return b.text
}

const RAW_TOKEN_RE = /\b(undefined|NaN)\b|\bnull\b|\[[A-Z][A-Z0-9_ :-]{2,}\]|\{\{[^}]*\}\}|\[object Object\]|\[DELIVERABLE:/

/** Every number the ledger holds, for the figure check (values, table cells). */
export function ledgerNumbers(ledger: ArtifactLedger): number[] {
  const out: number[] = []
  for (const f of Object.values(ledger.figures)) if (typeof f.value === 'number' && Number.isFinite(f.value)) out.push(f.value)
  for (const t of Object.values(ledger.tables)) for (const r of t.rows) for (const v of Object.values(r)) if (typeof v === 'number' && Number.isFinite(v)) out.push(v)
  return out
}

/**
 * The rendered page's visible text. Returns issues; an empty list means the page passed.
 * Money and percent figures are matched against the ledger (relative 2%, the matcher's own rule);
 * counts are NOT checked here (a count's noun is too loose for a whole page — "2 columns").
 */
export function checkRenderedText(text: string, ledger: ArtifactLedger): ArtifactCheckIssue[] {
  const issues: ArtifactCheckIssue[] = []
  const t = String(text ?? '')
  const raw = RAW_TOKEN_RE.exec(t)
  if (raw) issues.push({ code: 'raw_token', detail: 'the page shows a raw token: "' + raw[0] + '"' })
  const nums = ledgerNumbers(ledger)
  for (const f of extractAnswerFigures(t)) {
    if (f.kind === 'count') continue
    if (!matchesAny(f.value, nums, 'relative_2pct')) issues.push({ code: 'unverified_figure', detail: 'the page shows ' + f.raw + ', which is not in the data ledger' })
  }
  return issues
}

/** The plain visible text of an HTML page (script/style dropped, tags stripped, entities decoded). */
export function htmlToText(html: string): string {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}
