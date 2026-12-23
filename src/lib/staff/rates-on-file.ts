/**
 * TEAM-3 — what each person on the team is paid an hour, for anything that has to turn hours into dollars. Every rate comes from the one
 * resolver (resolveHourlyRateCents: dated rates first, then the profile). Nobody gets a stand-in: a person with no rate is `cents: null`, and
 * callers name them. A failed read throws, because "could not look" and "nothing on file" are different answers. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { localWallClock } from './award-pay'
import { resolveHourlyRateCents } from './pay-rates'

export interface StaffRate { id: string; name: string; first: string; mobile: string | null; cents: number | null }

export async function ratesOnFile(businessId: string, at: Date, timezone: string, opts: { ids?: string[] } = {}): Promise<StaffRate[]> {
  let q = supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,mobile').eq('business_id', businessId)
  // Named people are looked up whatever their status: someone who has left was still paid.
  q = opts.ids ? q.in('id', opts.ids) : q.eq('status', 'active')
  const [staffQ, datedQ] = await Promise.all([
    q.order('first_name').limit(500),
    // The resolver logs a failed read and falls back to the profile. Here the difference matters, so it is asked first.
    supabaseAdmin.from('staff_pay_rates').select('id').eq('business_id', businessId).limit(1),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  if (datedQ.error) throw new Error('staff_pay_rates read failed: ' + datedQ.error.message)
  const time = localWallClock(at.toISOString(), timezone).slice(11, 16)
  return Promise.all(((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string | null; preferred_name: string | null; mobile: string | null }>).map(async p => {
    const cents = await resolveHourlyRateCents(businessId, p.id, at, time, timezone, supabaseAdmin)
    return { id: p.id, name: `${p.first_name} ${p.last_name ?? ''}`.trim(), first: p.preferred_name || p.first_name, mobile: p.mobile, cents: cents > 0 ? cents : null }
  }))
}

/** The average of the rates that are on file, and who has none. null = nobody has one, so there is no wage to work with. */
export function teamRate(people: StaffRate[]): { cents: number | null; missing: string[] } {
  const known = people.filter(p => p.cents !== null)
  return { cents: known.length ? Math.round(known.reduce((t, p) => t + p.cents!, 0) / known.length) : null, missing: people.filter(p => p.cents === null).map(p => p.name) }
}

/** 135 of 141 live sheets (24 Dec 2026) have only staff_id. On old ones that is a till login, not a person, and then the pay on the sheet is all there is. */
export interface PaidSheet { staff_member_id: string | null; staff_id?: string | null; clock_in: string; hours_worked: number | string | null; total_pay_cents?: number | null; pay_rate_cents?: number | null }
/**
 * What each timesheet cost: the pay recorded on it, else its hours at the rate recorded on it, else at the person's rate that day. A sheet nobody can
 * price is counted, never costed at $0 or at a guess.
 */
export async function payForSheets(businessId: string, sheets: PaidSheet[], timezone: string): Promise<{ cents: Array<number | null>; total: number; unknown: number; unknown_hours: number }> {
  const cache = new Map<string, Promise<number>>()
  const cents = await Promise.all(sheets.map(async s => {
    const hours = Number(s.hours_worked ?? 0)
    if (Number(s.total_pay_cents) > 0) return Math.round(Number(s.total_pay_cents))
    if (!(hours > 0)) return 0
    if (Number(s.pay_rate_cents) > 0) return Math.round(Number(s.pay_rate_cents) * hours)
    const who = s.staff_member_id ?? s.staff_id
    if (!who) return null
    const wall = localWallClock(s.clock_in, timezone), k = who + wall.slice(0, 16)
    if (!cache.has(k)) cache.set(k, resolveHourlyRateCents(businessId, who, new Date(s.clock_in), wall.slice(11, 16), timezone, supabaseAdmin))
    const rate = await cache.get(k)!
    return rate > 0 ? Math.round(rate * hours) : null
  }))
  return { cents, total: cents.reduce<number>((t, c) => t + (c ?? 0), 0), unknown: cents.filter(c => c === null).length, unknown_hours: +sheets.reduce((t, s, i) => t + (cents[i] === null ? Number(s.hours_worked ?? 0) : 0), 0).toFixed(1) }
}
