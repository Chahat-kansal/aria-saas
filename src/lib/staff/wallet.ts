/**
 * TEAM-2 — the words and sums behind the staff app's Wallet. Pure: every dollar comes from TEAM-3's early-pay answer (award-priced hours
 * less the tax estimate). Aria holds no money, so nothing here is a balance: it is pay that is "earned, not yet paid".
 */
import { dollars } from './dollars'
import type { staffView } from './early-pay-store'

type Answer = NonNullable<Awaited<ReturnType<typeof staffView>>>
/** The route's answer. `withdrawn_on` is null for anyone who has not taken back their agreement; the inferred type leaves that out. */
export type WalletView = Omit<Answer, 'authorisation'> & { authorisation: Omit<Answer['authorisation'], 'withdrawn_on'> & { withdrawn_on: string | null } }
type Past = WalletView['history'][number]

/** "$1,250.50", "40" → cents. null when it is not an amount of money. */
export function toCents(text: string): number | null {
  const t = text.replace(/[$,\s]/g, '')
  return /^\d{1,6}(\.\d{1,2})?$/.test(t) && Number(t) > 0 ? Math.round(Number(t) * 100) : null
}

export interface WalletSums {
  /** After estimated tax. null = a shift has no pay rate, so the whole figure is unknown. */
  earned_cents: number | null
  /** Early pay already in their hands that is still to come off a pay. */
  to_come_off_cents: number
  /** What pay day would bring if no more hours were worked. null = unknown. */
  next_pay_cents: number | null
  /** They took back their agreement while some early pay is still out: nothing comes off, and new early pay waits for a talk with the manager. */
  stopped_owing_cents: number
  /** There is an agreement in force that they could take back. */
  can_withdraw: boolean
}
export function walletSums(v: Pick<WalletView, 'earned_cents' | 'tax_estimate_cents' | 'already_taken_cents' | 'history' | 'authorisation'>): WalletSums {
  const earned = v.earned_cents === null ? null : Math.max(0, v.earned_cents - v.tax_estimate_cents)
  // "Already taken" also counts requests not paid yet; only money they have received comes off a pay.
  const live = v.history.filter(h => h.status === 'waiting' || h.status === 'approved').reduce((t, h) => t + h.amount_cents, 0)
  const out = Math.max(0, v.already_taken_cents - live), stopped = v.authorisation.withdrawn_on !== null
  return {
    earned_cents: earned, to_come_off_cents: stopped ? 0 : out, next_pay_cents: earned === null ? null : Math.max(0, earned - (stopped ? 0 : out)),
    stopped_owing_cents: stopped ? out : 0, can_withdraw: !stopped && v.already_taken_cents > 0,
  }
}

const usd = dollars
/** Where one request is up to. `stopped`: the agreement was taken back, so the rest will not come off a pay. */
export function pastWords(h: Pick<Past, 'status' | 'amount_cents' | 'taken_off_pay_cents'>, stopped: boolean): string {
  if (h.status === 'waiting') return 'Waiting for your manager'
  if (h.status === 'approved') return 'Approved. Your workplace has not paid it yet'
  if (h.status === 'declined') return 'Not approved. Nothing was paid or taken'
  if (h.status === 'cancelled') return 'Cancelled. Nothing was paid or taken'
  const left = h.amount_cents - h.taken_off_pay_cents
  if (left <= 0) return 'Paid to you, and all of it has come off your pay'
  const so_far = h.taken_off_pay_cents > 0 ? `${usd(h.taken_off_pay_cents)} has come off your pay, ${usd(left)} ` : `${usd(left)} `
  return `Paid to you. ${so_far}${stopped ? 'does not come off your pay, because you took back your agreement' : 'still to come off'}`
}

/** Kept on the person's own phone and cleared when they sign out: the workplace has no reason to know. */
export const GOAL_KEY = 'aria-staff-goal'
export interface Goal { what: string; cents: number }
/** How far the pay someone has already earned goes towards a thing they named. A label on their own number: nothing is set aside. */
export const goalPct = (g: Goal, earned: number | null): number | null => (earned === null || g.cents <= 0 ? null : Math.min(100, Math.floor(earned / g.cents * 100)))
export function readGoal(raw: string | null): Goal | null {
  try { const g = JSON.parse(raw ?? 'null') as Partial<Goal> | null; return g && typeof g.what === 'string' && g.what && Number(g.cents) > 0 ? { what: g.what.slice(0, 40), cents: Math.round(Number(g.cents)) } : null } catch { return null }
}
