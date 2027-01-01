/**
 * MS-BOOK (M198) — a deposit when booking: what the owner set, what the guest is asked and told, and where each deposit has got to. Pure; the booking page uses it too.
 */
export type DepositMode = 'off' | 'everyone' | 'groups'
export interface Use { sale: string; cents: number; /** What gave some of it back: a refund or void id, and how much. */ back?: Record<string, number> }
export interface Deposit {
  code: string; cents: number; state: 'waiting' | 'paid' | 'void'
  /** The words the guest was shown, kept with the payment, and the rule behind them. */
  rule: string; refund_hours: number
  pi: string | null; made_at: string; paid_at: string | null
  uses: Use[]
  /** sending: pressed, Stripe has not finished. sent: it went back. */
  refund: { state: 'sending' | 'sent'; cents: number; n: number; at: string } | null
  /** Sent back from inside Stripe, not by Aria. */
  outside?: number
  /** Called off inside the rules, or by the shop: the money is the guest's. */
  owed: boolean
}
export interface DepositsDoc { mode: DepositMode; per_person_cents: number; /** 'groups': more people than this. */ over: number; refund_hours: number; /** Send it back by itself when a guest cancels inside the rules. */ auto_refund: boolean; managers: boolean; deposits: Record<string, Deposit> }
/**
 * How long Stripe's page stays open, in seconds, counted from when the booking was made. Stripe's own shortest is 30 minutes from when the page is made (its docs for
 * Checkout Sessions, expires_at, read 1 Jan 2027); the 20 seconds cover the time it takes to ask. The table is kept until a minute after that.
 */
export const PAGE_SEC = 30 * 60 + 20, HOLD_MIN = 32
export const MIN_PP = 100, MAX_PP = 50_000
const int = (v: unknown, lo: number, hi: number, or: number) => { const n = Math.round(Number(v)); return v !== null && v !== '' && Number.isFinite(n) && n >= lo && n <= hi ? n : or }
export function normaliseDeposits(raw: unknown): DepositsDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<DepositsDoc>, deposits: Record<string, Deposit> = {}
  for (const [id, d] of Object.entries(r.deposits && typeof r.deposits === 'object' ? r.deposits : {})) if (d && typeof d.cents === 'number') deposits[id] = { ...d, uses: Array.isArray(d.uses) ? d.uses : [], refund: d.refund ?? null, owed: d.owed === true }
  return { mode: r.mode === 'everyone' || r.mode === 'groups' ? r.mode : 'off', per_person_cents: int(r.per_person_cents, MIN_PP, MAX_PP, 1000), over: int(r.over, 1, 49, 6), refund_hours: int(r.refund_hours, 0, 336, 24), auto_refund: r.auto_refund === true, managers: r.managers === true, deposits }
}
export const amount = (cents: number) => `A$${(cents / 100).toFixed(2)}`
/** What this many people pay, in cents. 0 = no deposit. */
export function depositCents(d: Pick<DepositsDoc, 'mode' | 'per_person_cents' | 'over'>, party: number): number {
  return d.mode === 'off' || (d.mode === 'groups' && party <= d.over) ? 0 : d.per_person_cents * Math.max(1, Math.floor(party))
}
const hoursWords = (h: number) => (h % 24 === 0 && h >= 48 ? `${h / 24} days` : h === 1 ? '1 hour' : `${h} hours`)
/** What the guest reads before paying, and what is kept beside the payment. */
export function ruleWords(cents: number, hours: number, shop: string): string {
  return `The deposit is ${amount(cents)}, paid to ${shop} now and taken off your bill on the day. ${hours === 0 ? 'Cancel any time before your booking and it goes back to your card.' : `Cancel at least ${hoursWords(hours)} before your booking and it goes back to your card. Cancel later than that, or do not come, and ${shop} keeps it.`} If ${shop} cancels, it goes back to you.`
}
/** Cancelled in time? `startsAt` is the booking's own moment. */
export const inTime = (hours: number, startsAt: number, now: number): boolean => now <= startsAt - hours * 3_600_000
export function usedCents(d: Pick<Deposit, 'uses'>): number { let n = 0; for (const u of d.uses) { n += u.cents; for (const b of Object.values(u.back ?? {})) n -= b } return n }
/** What can still come off a bill, or go back to the card. */
export const leftOn = (d: Deposit): number => (d.state !== 'paid' || d.refund ? 0 : Math.max(0, d.cents - usedCents(d) - (d.outside ?? 0)))
/** The guest's money, waiting for a person to send it. */
export const toSendBack = (d: Deposit): number => (d.state === 'paid' && d.owed && d.refund?.state !== 'sent' ? (d.refund ? d.refund.cents : leftOn(d)) : 0)
