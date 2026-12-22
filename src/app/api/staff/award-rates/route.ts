export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { superRateFor } from '@/lib/staff/pay-tax'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zNumeric } from '@/lib/api/validate'
import { AU_AWARD_RATES, PUBLIC_HOLIDAYS } from '@/lib/staff/award-rates'
import { VERIFIED_AWARDS } from '@/lib/staff/award-pay'

// M21 — shifts to cost against an AU award. `shifts` is required: the handler maps it unguarded.
const AwardRatesBody = z.object({
  shifts: z.array(z.unknown()),
  base_hourly: zNumeric.nullish(),
  award_type: z.string().nullish(),
}).passthrough()

// AU_AWARD_RATES and PUBLIC_HOLIDAYS live in src/lib/staff/award-rates.ts (moved verbatim, MB1 P3).

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, AwardRatesBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  const award = AU_AWARD_RATES[(body.award_type ?? 'retail') as 'retail' | 'hospitality']
  const results = (body.shifts as Array<{ date: string; start_time: string; end_time: string; break_minutes?: number }>).map(shift => {
    const date = new Date(shift.date)
    const dow = date.getDay() // 0=Sun, 6=Sat
    const isPublicHoliday = PUBLIC_HOLIDAYS.includes(shift.date)
    const [sh, sm] = shift.start_time.split(':').map(Number)
    const [eh, em] = shift.end_time.split(':').map(Number)
    const totalMins = (eh * 60 + em) - (sh * 60 + sm) - (shift.break_minutes ?? 0)
    const hours = Math.max(0, totalMins / 60)

    let multiplier = award.multipliers.weekday
    let dayType = 'Weekday'
    if (isPublicHoliday) { multiplier = award.multipliers.public_holiday; dayType = 'Public holiday' }
    else if (dow === 0) { multiplier = award.multipliers.sunday; dayType = 'Sunday' }
    else if (dow === 6) { multiplier = award.multipliers.saturday; dayType = 'Saturday' }

    // Overtime: first 2h at 1.5x, then 2x (simplified — weekdays only)
    let base = body.base_hourly as number
    let regularHours = hours
    let overtimeCost = 0
    if (!isPublicHoliday && dow >= 1 && dow <= 5 && hours > 8) {
      const ot1 = Math.min(hours - 8, 2)
      const ot2 = Math.max(hours - 10, 0)
      regularHours = 8
      overtimeCost = (ot1 * base * award.multipliers.overtime_1) + (ot2 * base * award.multipliers.overtime_2)
    }

    const gross = (regularHours * base * multiplier) + overtimeCost
    const super_ = gross * superRateFor(null) / 100
    const tax = gross * 0.19 // simplified PAYG estimate

    return {
      date: shift.date,
      day_type: dayType,
      hours: Math.round(hours * 100) / 100,
      multiplier,
      base_hourly: base,
      gross: Math.round(gross * 100) / 100,
      super: Math.round(super_ * 100) / 100,
      tax: Math.round(tax * 100) / 100,
      net: Math.round((gross - tax) * 100) / 100,
    }
  })

  const totals = results.reduce((acc, r) => ({
    hours: acc.hours + r.hours,
    gross: acc.gross + r.gross,
    super: acc.super + r.super,
    tax: acc.tax + r.tax,
    net: acc.net + r.net,
  }), { hours:0, gross:0, super:0, tax:0, net:0 })

  return NextResponse.json({ shifts: results, totals, award: award.name })
}

export async function GET(_req: Request) {
  // FIX-MONEY-1 P8 — additive: the verified, sourced tables roster + payroll now pay with (award-pay.ts).
  return NextResponse.json({ awards: AU_AWARD_RATES, verified_awards: VERIFIED_AWARDS })
}

export const POST = withErrorCapture('staff/award-rates', _POST)
