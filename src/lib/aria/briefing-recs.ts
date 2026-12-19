// BRAIN-QUALITY-3 PHASE 3 — server-side shaping of Daily Brief recommendations.
//
// Live evidence (19 Dec 2026, "My Business", never traded): the council brief returned four cards
// that all said some version of "URGENT/IMMEDIATE: verify whether the shop was open, staff present,
// off-POS sales" — near-identical text, and badged "low" while the words said URGENT. The root cause
// (no lifecycle fact) is fixed in health-signals; this module is the server-side backstop so the API
// itself never returns duplicates, contradictory priorities, or internal tokens, whoever renders it.
//
// ⚠ OVERLAP, recorded on purpose: a parallel 19 Dec worker is adding CLIENT-side display helpers in
// src/lib/aria/briefing-display.ts (uncommitted at the time of writing, so not importable here).
// The two should converge on one implementation once both have landed — see RUN-BRAIN-QUALITY-3.

import type { SetupStep } from './business-lifecycle'

export type RecPriority = 'high' | 'medium' | 'low'

export interface RecLike {
  priority: RecPriority
  title: string
  description: string
}

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'is', 'was', 'were', 'be', 'it', 'this', 'that', 'with', 'your', 'you', 'if', 'whether', 'are', 'at', 'as', 'by', 'from', 'any', 'all', 'today', 'urgent', 'immediate', 'immediately', 'now',
  // Generic instruction verbs and filler: two cards that both say "verify X" / "check X" are the
  // same card; the verb carries no distinguishing content.
  'verify', 'confirm', 'check', 'ensure', 'make', 'sure', 'before', 'acting', 'act', 'aria', 'thing', 'cannot', 'can', 'not', 'need', 'should'])

/** Content words of a recommendation (lower-case, de-stopworded, crude singular). */
export function recTokens(text: string): Set<string> {
  return new Set(
    text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
      .filter(w => w.length > 2 && !STOP.has(w))
      .map(w => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w)),
  )
}

/** Overlap coefficient |A∩B| / min(|A|,|B|) — robust to one card being a longer restatement. */
export function recOverlap(a: string, b: string): number {
  const A = recTokens(a), B = recTokens(b)
  if (A.size === 0 || B.size === 0) return 0
  let inter = 0
  for (const t of A) if (B.has(t)) inter++
  return inter / Math.min(A.size, B.size)
}

export const NEAR_DUPLICATE = 0.6
const RANK: Record<RecPriority, number> = { high: 0, medium: 1, low: 2 }

/**
 * Keep the first of each near-duplicate group, but give the survivor the HIGHEST priority any member
 * of its group carried, so dropping a duplicate never silently demotes the point it was making.
 */
export function dedupeRecs<T extends RecLike>(recs: T[], threshold = NEAR_DUPLICATE): T[] {
  const kept: T[] = []
  for (const r of recs) {
    const twin = kept.find(k => recOverlap(k.title + ' ' + k.description, r.title + ' ' + r.description) >= threshold)
    if (!twin) { kept.push({ ...r }); continue }
    if (RANK[r.priority] < RANK[twin.priority]) twin.priority = r.priority
  }
  return kept
}

const URGENT_RE = /\b(urgent(ly)?|immediate(ly)?|critical|asap|right away)\b/i
const LEAD_LABEL_RE = /^\s*(urgent|immediate|critical|important|priority|action)\s*[:\-–—/]+\s*/i

/**
 * Wording and badge must agree. A card whose own words say URGENT is not "low"; and the shouted
 * "URGENT:" lead-in is dropped from the title, because the badge already carries the priority.
 */
export function reconcilePriority<T extends RecLike>(r: T): T {
  const title = r.title.replace(LEAD_LABEL_RE, '').replace(/^\w/, c => c.toUpperCase())
  const description = r.description.replace(LEAD_LABEL_RE, '').replace(/^\w/, c => c.toUpperCase())
  const urgent = URGENT_RE.test(r.title) || URGENT_RE.test(r.description)
  return { ...r, title, description, priority: urgent ? 'high' : r.priority }
}

const TOKEN_WORDS: Record<string, string> = {
  known_unknowns: 'things Aria cannot check',
  business_health: 'business health',
  pos_health: 'till health',
  available_ground_truth: 'your data',
  insufficient_sample: 'not enough data yet',
  business_lifecycle: 'setup progress',
  venue_clock: 'local time',
  next_steps: 'next steps',
}
const SNAKE_RE = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/gi

/** Internal snake_case tokens → owner words. URLs/paths/emails are left alone. */
export function scrubInternalTokens(text: string): string {
  if (!text) return text
  return text.replace(/\S+/g, chunk => {
    if (/:\/\/|[/@]/.test(chunk)) return chunk
    return chunk.replace(SNAKE_RE, tok => TOKEN_WORDS[tok.toLowerCase()] ?? tok.toLowerCase().split('_').join(' '))
  })
}

/** The whole server-side pass, in order. */
export function shapeBriefingRecs<T extends RecLike>(recs: T[]): T[] {
  const cleaned = recs.map(r => reconcilePriority({ ...r, title: scrubInternalTokens(r.title), description: scrubInternalTokens(r.description) }))
  return dedupeRecs(cleaned).sort((a, b) => RANK[a.priority] - RANK[b.priority])
}

/**
 * The setup coach: for a business that has never recorded a sale, the brief IS the setup plan —
 * each card one missing step with its real page. Deterministic, no model call, $0.
 * First step high (it unblocks the rest), the next two medium, the remainder low.
 */
export function setupCoachRecs(steps: SetupStep[]): Array<RecLike & { id: string; href: string; label: string }> {
  return steps.map((s, i) => ({
    id: 'setup-' + s.key,
    priority: (i === 0 ? 'high' : i < 3 ? 'medium' : 'low') as RecPriority,
    title: s.label,
    description: s.why,
    href: s.href,
    label: i === 0 ? 'Start here' : 'Open',
  }))
}

export function setupCoachBriefing(businessName: string | null, steps: SetupStep[], daysSinceCreated: number | null): string {
  const who = businessName?.trim() ? businessName.trim() : 'Your business'
  const first = steps[0]
  if (!first) return `${who} is set up. Ring up your first sale and Aria will start reading your trade from day one.`
  const age = daysSinceCreated != null ? ` (you opened your account ${daysSinceCreated === 0 ? 'today' : daysSinceCreated === 1 ? 'yesterday' : daysSinceCreated + ' days ago'})` : ''
  return `${who} hasn't recorded a sale in Aria yet${age}, so there's no trading to review — a $0 day is expected right now. `
    + `Next: ${first.label.toLowerCase()}. ${steps.length > 1 ? `After that, ${steps.length - 1} more setup step${steps.length - 1 === 1 ? '' : 's'} will get Aria reading your sales, stock and staff.` : ''}`.trim()
}
