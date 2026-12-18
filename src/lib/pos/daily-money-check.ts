import type { FigureReceipt } from '@/lib/aria/figure-receipt'

// SCAM-2 — DAILY MONEY CHECK. WATCH AND WARN ONLY.
//
// Three places say how much money a day made: the till, the bank, and Xero. When they agree the
// owner hears nothing. When two that are BOTH connected disagree, the owner gets one card naming
// the gap. A source that is not connected is "unknown — not connected", never $0 — a missing
// bank feed is not a bank that received nothing.
//
// Pure: the runner (daily-money-check-run.ts) loads the figures. No I/O, no LLM call.
//
// WHY THE BANK LOOKS AT AN OLDER DAY: card takings reach the bank a day or more later, so card
// takings for day D are compared with bank credits dated D+1..D+BANK_SETTLE_DAYS — and the check
// is only run once all of those days have passed (the runner picks D = today − BANK_SETTLE_DAYS − 1).
// Checking yesterday against today's bank would flag every healthy day.
//
// ⚠ The bank side is an upper bound, not a match: credits on those days include anything else paid
// in (transfers, refunds from suppliers). So only "the bank received LESS than the card takings"
// is a finding; "more" proves nothing and is never flagged.

export const BANK_SETTLE_DAYS = 3
/** Bank shortfall is flagged above the larger of these — merchant fees are often taken before payout. */
export const BANK_TOLERANCE_ABS = 5
export const BANK_TOLERANCE_PCT = 0.03
/** Xero holds a copy of the till's day, so it should match to the cent; $1 allows rounding. */
export const XERO_TOLERANCE_ABS = 1

export type SourceState<T> =
  | { state: 'known'; value: T; receipt: FigureReceipt }
  | { state: 'unknown'; reason: string }

export interface TillFigures {
  total: number
  cash: number | null
  card: number | null
  other: number | null
}

export interface MoneyCheckInput {
  day: string // the till day compared with Xero
  bankDay: string // the till day compared with the bank (older — see header)
  till: SourceState<TillFigures>
  bankTillCard: SourceState<number> // card takings on bankDay
  bank: SourceState<number> // credits dated bankDay+1 .. bankDay+BANK_SETTLE_DAYS
  xero: SourceState<number> // total_sales sent to Xero for `day`
}

export interface MoneyGap {
  kind: 'bank_short' | 'xero_mismatch'
  headline: string
  detail: string
  why: string
  gap: number
  receipts: FigureReceipt[]
}

export interface MoneyCheckResult {
  gaps: MoneyGap[]
  lines: string[] // one owner-readable line per source, unknowns included
}

const money = (n: number) => '$' + (Number(n) || 0).toFixed(2)

export function runMoneyCheck(input: MoneyCheckInput): MoneyCheckResult {
  const gaps: MoneyGap[] = []
  const lines: string[] = []
  const { till, bank, bankTillCard, xero } = input

  if (till.state === 'known') {
    const t = till.value
    const split = [t.cash != null ? `cash ${money(t.cash)}` : null, t.card != null ? `card ${money(t.card)}` : null, t.other != null ? `other ${money(t.other)}` : null].filter(Boolean)
    lines.push(`Till ${input.day}: ${money(t.total)} completed sales${split.length ? ` (${split.join(', ')})` : ' (split by tender unknown)'}.`)
  } else {
    lines.push(`Till ${input.day}: unknown — ${till.reason}`)
  }

  if (bank.state === 'unknown') {
    lines.push(`Bank: unknown — ${bank.reason}`)
  } else if (bankTillCard.state === 'unknown') {
    lines.push(`Bank: ${money(bank.value)} credited after ${input.bankDay}, but card takings for that day are unknown — ${bankTillCard.reason}`)
  } else {
    const card = bankTillCard.value
    const shortBy = card - bank.value
    const tol = Math.max(BANK_TOLERANCE_ABS, card * BANK_TOLERANCE_PCT)
    lines.push(`Bank: ${money(bank.value)} credited in the ${BANK_SETTLE_DAYS} days after ${input.bankDay}, against ${money(card)} card takings that day.`)
    if (shortBy > tol) {
      gaps.push({
        kind: 'bank_short',
        headline: `Bank received ${money(shortBy)} less than card takings for ${input.bankDay}`,
        detail: `Card takings ${money(card)}; all bank credits in the ${BANK_SETTLE_DAYS} days after came to ${money(bank.value)}.`,
        why: `Card money normally lands within a few days. Flagged when the shortfall is over ${money(BANK_TOLERANCE_ABS)} and over ${Math.round(BANK_TOLERANCE_PCT * 100)}% of card takings, so normal merchant fees are not flagged. A late payout, a chargeback or a change to where payouts go would all show up like this — the last is worth ruling out first.`,
        gap: Math.round(shortBy * 100) / 100,
        receipts: [bankTillCard.receipt, bank.receipt],
      })
    }
  }

  if (xero.state === 'unknown') {
    lines.push(`Xero: unknown — ${xero.reason}`)
  } else if (till.state === 'unknown') {
    lines.push(`Xero: ${money(xero.value)} recorded for ${input.day}; till total unknown, so not compared.`)
  } else {
    const diff = xero.value - till.value.total
    lines.push(`Xero: ${money(xero.value)} recorded for ${input.day}.`)
    if (Math.abs(diff) > XERO_TOLERANCE_ABS) {
      gaps.push({
        kind: 'xero_mismatch',
        headline: `Xero shows ${money(Math.abs(diff))} ${diff < 0 ? 'less' : 'more'} than the till for ${input.day}`,
        detail: `Till ${money(till.value.total)}; Xero ${money(xero.value)}.`,
        why: 'Xero is meant to hold the same day the till recorded. A gap means the books and the till disagree — a sale edited after it was sent, a sync that cut the day at a different time, or an entry changed in Xero.',
        gap: Math.round(Math.abs(diff) * 100) / 100,
        receipts: [till.receipt, xero.receipt],
      })
    }
  }

  return { gaps, lines }
}

export const MONEY_CHECK_KIND = 'daily_money_check'

export function buildMoneyCheckCard(day: string, result: MoneyCheckResult): {
  title: string; subtitle: string; aria_reason: string; priority: 'urgent' | 'important'; payload: Record<string, unknown>
} | null {
  if (result.gaps.length === 0) return null
  return {
    title: `Money check: ${result.gaps.length === 1 ? 'a gap' : `${result.gaps.length} gaps`} between till, bank and Xero`,
    subtitle: result.gaps.map(g => g.headline).join(' · '),
    aria_reason: result.gaps.map(g => `${g.headline}. ${g.detail} Why: ${g.why}`).join('\n\n')
      + '\n\nWhat each source said:\n' + result.lines.join('\n')
      + '\n\nAria has not changed anything — this is a heads-up to check.',
    priority: result.gaps.some(g => g.kind === 'bank_short') ? 'urgent' : 'important',
    payload: { day, watch_only: true, gaps: result.gaps, lines: result.lines },
  }
}
