/**
 * OTHER-AI-45 P6 — ARIA SPEAKS FIRST, ON THE SHIFT CLOCK (Meta Muse opens 26.8% of sessions with its own
 * suggestion — and wins day 1, not day 30). Aria's version opens with ONE item from the ledger, picked by
 * where the venue is in its day, with a one-tap action that runs a $0 job skill or opens the decision:
 *   before 11:00  pre-open      stock below par → "Draft the order" (/order); else today's regulars (/regulars)
 *   11:00–14:30   service       QUIET unless decisions are waiting — the rush is not the time to chat
 *   14:30–19:00   after the rush decisions waiting → open them; else stock below par → /order
 *   from 19:00    close         today's takings so far → "Close the day" (/close)
 * Pure. A fact that could not be read is null and never produces an item built on it (GROUNDING-TEETH).
 */
export interface OpenerFacts { low_stock: number | null; decisions: number | null; takings_today: number | null; sales_today: number | null }
export interface Opener {
  phase: 'pre_open' | 'service' | 'after_rush' | 'close'
  headline: string
  detail: string
  action: { label: string; kind: 'ask'; value: string } | { label: string; kind: 'link'; value: string }
}

export function shiftPhase(minutes: number): Opener['phase'] {
  if (minutes < 11 * 60) return 'pre_open'
  if (minutes < 14 * 60 + 30) return 'service'
  if (minutes < 19 * 60) return 'after_rush'
  return 'close'
}

const plural = (n: number, w: string) => n + ' ' + w + (n === 1 ? '' : 's')

export function pickShiftOpener(minutes: number, f: OpenerFacts, decisionsHref: string): Opener | null {
  const phase = shiftPhase(minutes)
  const decisions = f.decisions && f.decisions > 0 ? { phase, headline: plural(f.decisions, 'decision') + ' waiting on you', detail: 'One tap each — nothing happens until you approve.', action: { label: 'Open decisions', kind: 'link' as const, value: decisionsHref } } : null
  const order = f.low_stock && f.low_stock > 0 ? { phase, headline: plural(f.low_stock, 'item') + ' below par', detail: 'I\u2019ll draft the supplier order from stock and the last 28 days of sales. Nothing is sent.', action: { label: 'Draft the order', kind: 'ask' as const, value: '/order' } } : null
  if (phase === 'pre_open') return order ?? { phase, headline: 'Who\u2019s likely in today', detail: 'Your walk-in regulars for today, their usual order and who\u2019s overdue.', action: { label: 'Show regulars', kind: 'ask', value: '/regulars' } }
  if (phase === 'service') return decisions
  if (phase === 'after_rush') return decisions ?? order
  if (f.takings_today == null) return null
  return { phase, headline: 'Today so far: $' + f.takings_today.toFixed(2) + (f.sales_today != null ? ' from ' + plural(f.sales_today, 'sale') : ''), detail: 'Takings, payments, refunds, voids, best sellers and the drawer, in one go.', action: { label: 'Close the day', kind: 'ask', value: '/close' } }
}
