// BRAIN-QUALITY-3 PHASE 4 — what an owner-facing question chip may look like.
//
// Live (19 Dec 2026): the Ask Aria welcome chips were paragraphs — "Why is my revenue $0.00 today
// and this entire week? Should I investigate if there's a technical issue…" — and the follow-up
// chips asked a brand-new owner whether the shop had been open. A chip is a thing to tap, not a
// thing to read: short, plain, and about the business's actual stage.

import type { BusinessLifecycle, SetupStep } from '../business-lifecycle'

export const MAX_CHIP_CHARS = 60

/** One chip, tidied: whitespace collapsed, no markdown/quotes, no internal snake_case. */
export function tidyChip(s: unknown): string | null {
  if (typeof s !== 'string') return null
  const t = s.replace(/[*`#>]+/g, '').replace(/\s+/g, ' ').trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim()
  if (!t) return null
  if (/\b[a-z]+_[a-z_]+\b/.test(t)) return null // an internal token leaked — not shown to an owner
  if (t.length > MAX_CHIP_CHARS) return null
  return t
}

/** Keep the good ones (deduped, in order); top up from `fallback`; never more than `max`. */
export function shapeChips(list: unknown, fallback: string[], max = 4): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const push = (s: string | null) => {
    if (!s) return
    const k = s.toLowerCase()
    if (seen.has(k) || out.length >= max) return
    seen.add(k); out.push(s)
  }
  for (const s of Array.isArray(list) ? list : []) push(tidyChip(s))
  for (const s of fallback) push(tidyChip(s))
  return out
}

const STEP_CHIP: Record<SetupStep['key'], string> = {
  add_products: 'How do I add my products?',
  import_history: 'Can I import my past sales?',
  connect_pos: 'Can you connect to my Square or Shopify?',
  first_sale: 'How do I ring up my first sale?',
  add_staff: 'How do I add my staff?',
  set_weekly_target: 'Help me set a weekly sales target',
  set_hours: 'How do I set my trading hours?',
}

/**
 * Chips grounded in the stage — deterministic, no model call.
 * setup: the next missing steps, as questions. early: what the little history can and can't say.
 */
export function stageChips(lc: Pick<BusinessLifecycle, 'stage' | 'next_steps'>): string[] {
  if (lc.stage === 'setup') {
    return ['What should I set up first?', ...lc.next_steps.map(s => STEP_CHIP[s.key])].slice(0, 4)
  }
  if (lc.stage === 'early') {
    return [
      'What have I sold so far?',
      'What will you track once I have more sales?',
      ...lc.next_steps.map(s => STEP_CHIP[s.key]),
      'What were my best sellers so far?',
    ].slice(0, 4)
  }
  return []
}
