import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { businessType } from '@/lib/industry/business-type'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { getRevenueForRange } from '@/lib/aria/revenue-snapshot'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { payForSheets, type PaidSheet } from '@/lib/staff/rates-on-file'
import { addDaysYmd, todayAEST, toAESTEnd, toAESTStart, toAESTWallClock, ymdDiffDays } from '@/lib/date-au'
import { GROUP_FOR_TYPE, type GroupKey } from './ato'
import { compare, MIN_COVERAGE, MIN_DAYS, type Comparison, type Figures } from './compare'

/** Costs, wages and rent are read over this many days, ending yesterday: a part day would make wages look high at 9 am. */
export const WINDOW = 28
/** More of the hours than this with no known pay, and the wage share is not given. */
const MAX_UNKNOWN_HOURS = 0.1

async function pages<T>(what: string, read: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < 60_000; from += 1000) {
    const { data, error } = await read(from, from + 999)
    if (error) throw new Error(what + ' read failed: ' + error.message)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < 1000) break
  }
  return out
}

/** Rent the owner typed as a monthly amount on Cash flow, else rent they recorded with dates, as a monthly figure. Pure. */
export function rentFrom(rows: Array<{ label: string | null; category: string | null; amount: number | string | null; expense_date: string | null; date: string | null }>, today: string): number | null {
  const dollars = (xs: typeof rows) => { let t = 0; for (const x of xs) t += Number(x.amount); return t }
  const rent = rows.filter(r => /\b(rent|lease)\b/i.test(String(r.label ?? '') + ' ' + String(r.category ?? '')) && Number(r.amount) > 0)
  const monthly = rent.filter(r => !r.expense_date && !r.date)
  if (monthly.length) return dollars(monthly)
  const since = addDaysYmd(today, -90), dated = rent.filter(r => { const d = String(r.expense_date ?? r.date).slice(0, 10); return d >= since && d <= today })
  return dated.length ? dollars(dated) / 3 : null
}

export async function readFigures(businessId: string): Promise<Figures> {
  const tz = await resolveBusinessTimezone(businessId), today = todayAEST(tz), last = addDaysYmd(today, -1), start = addDaysYmd(today, -WINDOW)
  const from = toAESTStart(start, tz), to = toAESTEnd(last, tz)
  const firstQ = await supabaseAdmin.from('pos_sales').select('created_at').eq('business_id', businessId).eq('status', 'completed').order('created_at', { ascending: true }).limit(1).maybeSingle()
  if (firstQ.error) throw new Error('first sale read failed: ' + firstQ.error.message)
  const first = (firstQ.data as { created_at?: string } | null)?.created_at
  // Whole days of trading before today, on the venue's own calendar.
  const days = first ? Math.max(0, Math.min(365, ymdDiffDays(toAESTWallClock(first, tz).toISOString().slice(0, 10), today))) : 0
  const none: Figures = { sales: 0, days, yearly: null, goodsPct: null, goodsCoverage: 0, wages: null, wagesNote: null, rentMonthly: null }
  if (days < MIN_DAYS) return none

  const [year, recent, taxes, items, costs, sheets, expenses] = await Promise.all([
    getRevenueForRange(businessId, addDaysYmd(today, -days), last, tz),
    getRevenueForRange(businessId, start, last, tz),
    pages<{ tax_amount: number | null }>('sales', (a, z) => supabaseAdmin.from('pos_sales').select('tax_amount').eq('business_id', businessId).eq('status', 'completed').gte('created_at', from).lte('created_at', to).order('id').range(a, z)),
    pages<{ product_id: string | null; product_name: string | null; quantity: number | null; line_total: number | null }>('sale items', (a, z) => supabaseAdmin.from('pos_sale_items').select('product_id, product_name, quantity, line_total, pos_sales!inner(business_id, status, created_at)').eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', from).lte('pos_sales.created_at', to).order('id').range(a, z)),
    resolveCostBatch(supabaseAdmin, businessId, null),
    pages<PaidSheet>('timesheets', (a, z) => supabaseAdmin.from('pos_timesheets').select('staff_member_id, staff_id, clock_in, hours_worked, total_pay_cents, pay_rate_cents').eq('business_id', businessId).gte('clock_in', from).lte('clock_in', to).order('id').range(a, z)),
    allRows(supabaseAdmin.from('business_expenses').select('label, category, amount, expense_date, date').eq('business_id', businessId).order('id')),
  ])
  if (expenses.error) throw new Error('expenses read failed: ' + expenses.error.message)

  const gross = recent.revenue, tax = taxes.reduce((t, s) => t + Number(s.tax_amount ?? 0), 0)
  if (!(gross > 0)) return none
  const exGst = (gross - tax) / gross
  let known = 0, all = 0, cost = 0, worst = 1, suspect: string | null = null
  for (const i of items) {
    const line = Number(i.line_total ?? 0), unit = i.product_id ? costs.get(i.product_id)?.cost ?? null : null
    all += line
    if (unit !== null) {
      const goods = unit * Number(i.quantity ?? 0)
      known += line; cost += goods
      if (line > 0 && goods / (line * exGst) > worst) { worst = goods / (line * exGst); suspect = i.product_name }
    }
  }
  const coverage = all > 0 ? known / all : 0
  const pay = sheets.length ? await payForSheets(businessId, sheets, tz) : null
  const hours = sheets.reduce((t, s) => t + Number(s.hours_worked ?? 0), 0)
  const wagesKnown = pay !== null && hours > 0 && pay.unknown_hours / hours <= MAX_UNKNOWN_HOURS
  return {
    sales: gross - tax, days, yearly: (year.revenue * exGst * 365) / days,
    goodsPct: coverage >= MIN_COVERAGE && known > 0 ? (cost / (known * exGst)) * 100 : null, goodsCoverage: coverage, goodsSuspect: suspect,
    wages: wagesKnown ? pay.total / 100 : null,
    wagesNote: !pay || hours <= 0 ? 'There are no timesheets for the last ' + WINDOW + ' days.' : wagesKnown ? null : Math.round(pay.unknown_hours) + ' of ' + Math.round(hours) + ' hours worked have no pay rate, so this would mislead you.',
    rentMonthly: rentFrom((expenses.data ?? []) as Parameters<typeof rentFrom>[0], today),
  }
}

/** `picked` wins over the type on file. Throws when a read fails: a comparison with half the figures would be a wrong one. */
export async function loadComparison(businessId: string, picked: GroupKey | null = null): Promise<Comparison> {
  const [{ data, error }, figures] = await Promise.all([
    supabaseAdmin.from('businesses').select('industry, industry_subtype').eq('id', businessId).maybeSingle(),
    readFigures(businessId),
  ])
  if (error) throw new Error('business read failed: ' + error.message)
  const t = data as { industry?: string | null; industry_subtype?: string | null } | null
  return compare(picked ?? GROUP_FOR_TYPE[businessType(t?.industry, t?.industry_subtype)] ?? null, figures)
}
