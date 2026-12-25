import { createServerSupabaseClient } from '@/lib/supabase-server'
import { localWallClock } from './award-pay'
import type { SupabaseClient } from '@supabase/supabase-js'
import { allRows } from '@/lib/pos/read-all'

/**
 * TEAM-3 — a rate typed on the profile has to be the rate that is paid. Pricing reads the dated rates first and the profile only when there
 * are none, so once someone has a dated rate, changing the profile changed nothing. This adds the new figure to the dated rates from today.
 * Returns a sentence when it could not. No dated rate = nothing to do.
 */
export async function followRate(businessId: string, staffId: string, cents: number, now = new Date()): Promise<string | null> {
  const { supabaseAdmin } = await import('@/lib/supabase-admin'), { resolveBusinessTimezone } = await import('@/lib/aria/business-timezone')
  const today = localWallClock(now.toISOString(), await resolveBusinessTimezone(businessId)).slice(0, 10)
  const { data, error } = await supabaseAdmin.from('staff_pay_rates').select('id,hourly_rate_cents,effective_from').eq('business_id', businessId).eq('staff_member_id', staffId).eq('rate_type', 'default').lte('effective_from', today).order('effective_from', { ascending: false }).limit(1)
  if (error) return error.message
  const cur = (data ?? [])[0] as { id: string; hourly_rate_cents: number; effective_from: string } | undefined
  if (!cur || cur.hourly_rate_cents === cents) return null
  const w = cur.effective_from === today ? await supabaseAdmin.from('staff_pay_rates').update({ hourly_rate_cents: cents, updated_at: now.toISOString() }).eq('id', cur.id).eq('business_id', businessId)
    : await supabaseAdmin.from('staff_pay_rates').insert({ business_id: businessId, staff_member_id: staffId, rate_type: 'default', hourly_rate_cents: cents, effective_from: today, notes: 'Changed on the profile' })
  return w.error ? w.error.message : null
}

/** TEAM-7 — every rate the lookup below could need for some people, read once instead of twice for every shift. */
export interface RateBook { dated: Map<string, Array<Record<string, unknown>>>; profile: Map<string, number> }
/** Throws when it cannot be read: a price from half a book would look like a price. */
export async function loadRateBook(businessId: string, staffIds: string[], db: SupabaseClient): Promise<RateBook> {
  const ids = [...new Set(staffIds.filter(Boolean))], book: RateBook = { dated: new Map(), profile: new Map() }
  if (!ids.length) return book
  const [d, p] = await Promise.all([
    allRows(db.from('staff_pay_rates').select('*').eq('business_id', businessId).in('staff_member_id', ids).order('effective_from', { ascending: false }).order('id')),
    db.from('staff_members').select('id,pay_rate_cents').eq('business_id', businessId).in('id', ids),
  ])
  if (d.error) throw new Error('staff_pay_rates read failed: ' + d.error.message)
  if (p.error) throw new Error('staff_members rate read failed: ' + p.error.message)
  for (const r of (d.data ?? []) as Array<Record<string, unknown>>) { const k = String(r.staff_member_id); book.dated.set(k, [...(book.dated.get(k) ?? []), r]) }
  for (const r of (p.data ?? []) as Array<{ id: string; pay_rate_cents: number | null }>) book.profile.set(r.id, Number(r.pay_rate_cents) || 0)
  return book
}

export async function resolveHourlyRateCents(
  businessId: string,
  staffMemberId: string,
  onDate: Date,
  atTime?: string,
  /** FIX-ROSTER-TZ — the venue's IANA zone. Given, the rate's effective date and weekday/weekend day are
   *  read on the venue's wall clock (a 7 am Sunday Melbourne shift picks the Sunday rate). Omitted =
   *  the old behaviour (UTC date, server-local weekday). Pass `atTime` on the same clock. */
  timezone?: string | null,
  /** ROSTER-ONE — read with this client instead of the caller's session (a cron has none). */
  db?: SupabaseClient,
  /** TEAM-7 — already read (loadRateBook): nothing is asked of the database. */
  book?: RateBook,
): Promise<number> {
  const wall = timezone ? localWallClock(onDate.toISOString(), timezone) : null
  const dateStr = wall ? wall.slice(0, 10) : onDate.toISOString().slice(0, 10)
  const dayIndex = wall ? new Date(dateStr + 'T12:00:00Z').getUTCDay() : onDate.getDay()

  const supabase = book ? null : db ?? createServerSupabaseClient()
  const { data: rates, error: ratesErr } = !supabase
    ? { data: (book!.dated.get(staffMemberId) ?? []).filter(r => String(r.effective_from).slice(0, 10) <= dateStr && (r.effective_until == null || String(r.effective_until).slice(0, 10) >= dateStr)), error: null }
    : await supabase
    .from('staff_pay_rates')
    .select('*')
    .eq('business_id', businessId)
    .eq('staff_member_id', staffMemberId)
    .lte('effective_from', dateStr)
    .or(`effective_until.is.null,effective_until.gte.${dateStr}`)
    .order('effective_from', { ascending: false })

  // The profile rate is still the best answer when this read fails, but it must not look like "no dated rate".
  if (ratesErr) console.error('[pay-rates] staff_pay_rates read failed, using the profile rate:', ratesErr.message)

  if (!rates || rates.length === 0) {
    if (!supabase) return book!.profile.get(staffMemberId) ?? 0
    const { data: sm, error: smErr } = await supabase.from('staff_members')
      .select('pay_rate_cents').eq('id', staffMemberId).maybeSingle()
    if (smErr) console.error('[pay-rates] staff_members rate read failed:', smErr.message)
    return Number(sm?.pay_rate_cents) || 0
  }

  const isWeekend = dayIndex === 0 || dayIndex === 6
  const matchesDay = (r: Record<string, unknown>) => {
    const days = r.applies_to_days as number[] | null
    if (!days || days.length === 0) return true
    return days.includes(dayIndex)
  }

  if (atTime) {
    const evening = rates.find(r =>
      String(r.rate_type) === 'evening' &&
      r.applies_from_time && r.applies_until_time &&
      atTime >= String(r.applies_from_time) &&
      atTime <= String(r.applies_until_time) &&
      matchesDay(r as Record<string, unknown>)
    )
    if (evening) return Number(evening.hourly_rate_cents) || 0
  }

  const weekend = isWeekend
    ? rates.find(r => String(r.rate_type) === 'weekend' && matchesDay(r as Record<string, unknown>))
    : null
  if (weekend) return Number(weekend.hourly_rate_cents) || 0

  const weekday = !isWeekend
    ? rates.find(r => String(r.rate_type) === 'weekday' && matchesDay(r as Record<string, unknown>))
    : null
  if (weekday) return Number(weekday.hourly_rate_cents) || 0

  const defaultRate = rates.find(r => String(r.rate_type) === 'default')
  if (defaultRate) return Number(defaultRate.hourly_rate_cents) || 0

  return Number(rates[0].hourly_rate_cents) || 0
}

export function centsToDisplay(cents: number): string {
  return ((Number(cents) || 0) / 100).toFixed(2)
}

export function dollarsToCents(dollars: number | string): number {
  return Math.round((Number(dollars) || 0) * 100)
}
