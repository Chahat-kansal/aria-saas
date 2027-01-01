/**
 * M188 — may this be answered without signing in (a link, or a reply by text)? Pure. Money, pay, bank details, prices, anything about who may do what, and anything
 * Aria itself carries out on a yes all need the app: there the owner proves it is them, and the thing is really done. What is left is a yes that is written down.
 */
const NEEDS_APP = /(^|_)(pay|paid|payrun|payroll|payment|payments|wage|wages|super|bank|money|refund|refunds|card|cash|invoice|invoices|bill|bills|tax|bas|price|prices|pricing|gift|credit|loan|finance|financing|fraud|security|permission|access|connector|hypothesis|reward_window)(_|$)/
const WORDS = /\b(bsb|bank (account|details)|account number|pay ?run|payroll|wages?|superannuation|password)\b/i
export function needsSignIn(r: { domain?: unknown; requires_stepup?: unknown; kind?: unknown; action_type?: unknown; title?: unknown; description?: unknown; action_data?: unknown }): boolean {
  return r.domain === 'money' || !r.domain || r.requires_stepup === true || !String(r.title ?? '').trim()
    || [r.kind, r.action_type].some(k => NEEDS_APP.test(String(k ?? '').toLowerCase())) || WORDS.test(`${r.title} ${r.description ?? ''}`)
    || !!(r.action_data as { hypothesis_id?: unknown } | null)?.hypothesis_id
}
