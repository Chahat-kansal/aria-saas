import { businessNow, ymdDiffDays } from '@/lib/date-au'

// FIX-ROUND-4A P1 (phone audit T1) — THE OBSERVED-WINDOW FACT FOR EVERY "ARIA SAYS" PROMPT.
//
// THE BUG (live, 20 Dec 2026, "My Business" — account 7 days old, 0 customers, 0 campaigns):
// Marketing's card said "No marketing has gone out in 60 days — with Christmas five days away…
// every day without one is revenue left on the table." The prompt was handed `Last 60d: 0 campaigns`
// and nothing that said the account had existed for 7 of those 60 days. The model reported the
// window it was given as history it had observed.
//
// RULE 19 — extract the missing fact. Every fixed-window context in /api/aria/page-insight now
// labels its window with what Aria could actually have seen: min(account age, window), and says so
// in words when the account is younger than the window. A model cannot claim "60 days of silence"
// when the data line reads "the 7 days since the account opened".

export interface ObservedWindow {
  /** Days of history Aria could have seen inside the requested window. */
  days: number
  /** True when the account is at least as old as the window (or its age is unknown). */
  full: boolean
  /** Prompt-ready label for the start of a context line, e.g. "Last 30 days" or "In the 7 days since the account opened (not 60 — there is no earlier history)". */
  label: string
}

/** Days since the business row was created, in the venue calendar. null when unknown. */
export function accountAgeDays(createdAt: string | null | undefined, tz?: string | null, now: Date = new Date()): number | null {
  if (!createdAt) return null
  const t = new Date(createdAt)
  if (Number.isNaN(t.getTime())) return null
  return Math.max(0, ymdDiffDays(businessNow(tz, t).date, businessNow(tz, now).date))
}

/** The honest window: min(account age, requested window). Pure. */
export function observedWindow(windowDays: number, ageDays: number | null): ObservedWindow {
  if (ageDays == null || ageDays >= windowDays) {
    return { days: windowDays, full: true, label: `Last ${windowDays} days` }
  }
  if (ageDays === 0) {
    return { days: 0, full: false, label: `Today only (the account was opened today, so there is no earlier history — not ${windowDays} days)` }
  }
  return {
    days: ageDays,
    full: false,
    label: `In the ${ageDays} day${ageDays === 1 ? '' : 's'} since the account was opened (not ${windowDays} — there is no earlier history)`,
  }
}

/**
 * Marketing with nothing to read: no campaign in the window AND no customer on file. Returns the
 * plain statement of that state, or null when there is something for the model to work with.
 */
export function marketingEmptyVerdict(c: { campaigns: number; customers: number; ageDays: number | null }): string | null {
  if (c.campaigns > 0 || c.customers > 0) return null
  const since = c.ageDays == null ? '' : c.ageDays === 0 ? ' since the account opened today' : ` in the ${c.ageDays} day${c.ageDays === 1 ? '' : 's'} since the account opened`
  return `No campaigns yet${since}, and no customers on file to send one to. Add customers (or attach a customer to a sale) and Aria can suggest your first campaign.`
}

/** One fact line for the system prompt: how old the account is, so no window is read as longer history. */
export function accountAgeFact(ageDays: number | null): string {
  if (ageDays == null) return ''
  if (ageDays === 0) return 'ACCOUNT AGE (fact): this business opened its Aria account today. Aria has no history before today; never describe a longer period as observed.'
  return `ACCOUNT AGE (fact): this business opened its Aria account ${ageDays} day${ageDays === 1 ? '' : 's'} ago. Aria has no history before that; never describe a longer period ("in 60 days", "for months") as observed.`
}

/**
 * FIX-ROUND-7 P1 (phone audit 5, V2) — Loyalty's card said "No loyalty members yet — the program is live"
 * while Share's hub checklist said "Loyalty: Not yet configured". The prompt carried only enrolled and
 * lapsing counts, so the model supplied a status. RULE 19: the facts go in — whether the program is set
 * up (pos_loyalty_config.public_enrol_enabled, the same flag Share's checklist reads) and how many are
 * enrolled. With nobody enrolled there is nothing to analyse, so the card states the setup fact itself.
 */
export function loyaltyFacts(c: { configured: boolean | null; enrolled: number; aboutToLapse: number; topPoints: number; windowNote: string }): { ctx: string; verdict: string | null } {
  const setup = c.configured === null
    ? 'Loyalty setup status: unknown (could not be read).'
    : c.configured
      ? 'Loyalty program: set up — customers can join (public enrolment is on).'
      : 'Loyalty program: NOT set up yet — public enrolment is off, so customers cannot join on their own.'
  const ctx = `${setup} ${c.enrolled} customers enrolled in loyalty (holding points). ${c.aboutToLapse} have >50 points and haven't visited in 60+ days${c.windowNote}. Top 5 customers hold ${c.topPoints} points combined.`
  if (c.enrolled > 0) return { ctx, verdict: null }
  const verdict = c.configured === false
    ? 'No loyalty members yet, and loyalty isn\'t set up — turn on enrolment in Loyalty so customers can start joining.'
    : c.configured === true
      ? 'Loyalty is set up, but no customers have joined yet — share your join link or QR at the counter to get the first members.'
      : null
  return { ctx, verdict }
}

/** "x% of enrolled" — "—" when nobody is enrolled (0 of 0 is not 0%). */
export function shareOfEnrolled(active: number, enrolled: number): string {
  if (!(enrolled > 0)) return '—'
  return `${Math.round((active / enrolled) * 100)}% of enrolled`
}
