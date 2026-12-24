import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { todayAEST } from '@/lib/date-au'
import { getRevenueSnapshot } from '@/lib/aria/revenue-snapshot'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { payForSheets } from '@/lib/staff/rates-on-file'

export interface LabourRealtime {
  labour_pct: number
  active_staff_count: number
  active_staff_names: string[]
  cost_so_far: number
  revenue_today: number
  threshold_pct: number
  target_pct: number
  over_threshold: boolean
  /** false = somebody clocked in has no pay rate on file (or it could not be read). The two cost figures then cover only the others. */
  labour_known: boolean
  /** Who is on the clock with no pay rate on file. */
  unpaid_rate_names: string[]
}

// OWNER-APP PH-1 — extracted from api/agents/labour/realtime/route.ts (zero behavior change to
// that route, same math) so the owner-app's Today screen can read the same real-time labour%
// this app already computes elsewhere, instead of a second, driftable copy of the same query.
// Extended with active_staff_names (staff_members.first_name/last_name — RULE 6: no `name` column
// on staff_members) for the "<name> has the counter" line — the existing route never needed names,
// only a count.
export async function getLabourRealtime(businessId: string): Promise<LabourRealtime> {
  const now = new Date()

  const [activeStaffRes, snapshot, settingsRes] = await Promise.all([
    allRows(supabaseAdmin
      .from('pos_timesheets')
      .select('clock_in,staff_member_id,staff_id,pay_rate_cents')
      .eq('business_id', businessId)
      .is('clock_out', null).order('id')),
    // OWNER-APP PH-1 — was a hand-rolled pos_sales sum here (caught by canon-rail-guard's ad-hoc-
    // revenue-sum rule on push). Uses the canonical getRevenueSnapshot() instead — the same source
    // the owner-app's own Today screen uses for its SALES stat, so the two numbers (sales, and
    // labour% which divides by this same revenue figure) can never drift apart from each other.
    getRevenueSnapshot(businessId, todayAEST()),
    supabaseAdmin
      .from('agent_settings')
      .select('config')
      .eq('business_id', businessId)
      .eq('agent_type', 'labour_optimisation')
      .maybeSingle(),
  ])

  const cfg = (settingsRes.data?.config as Record<string, unknown>) ?? {}
  const threshold = Number(cfg.labour_pct_threshold ?? 38)
  const targetPct = Number(cfg.target_labour_pct ?? 30)

  // COLUMN-TRUTH — a person with no rate used to be costed at $25 an hour. Rates come from the one resolver now, and
  // nobody gets a stand-in: the known cost is shown as what it is, beside who is missing from it.
  if (activeStaffRes.error) console.error('[labour-realtime] who is on the clock could not be read:', activeStaffRes.error.message)
  const activeStaff = (activeStaffRes.data ?? []).filter(t => t.clock_in)
  const idOf = (t: { staff_member_id: string | null; staff_id: string | null }) => t.staff_member_id ?? t.staff_id
  const ids = [...new Set(activeStaff.map(idOf).filter((x): x is string => !!x))]
  const people = ids.length
    ? await supabaseAdmin.from('staff_members').select('id,first_name,last_name').eq('business_id', businessId).in('id', ids)
    : { data: [], error: null }
  if (people.error) console.error('[labour-realtime] names could not be read:', people.error.message)
  const nameOf = new Map((people.data ?? []).map(p => [p.id as string, [p.first_name, p.last_name].filter(Boolean).join(' ')]))
  const nameFor = (t: { staff_member_id: string | null; staff_id: string | null }) => nameOf.get(idOf(t) ?? '')
  const names = activeStaff.map(nameFor).filter((n): n is string => !!n)

  let labourCostSoFar = 0
  let labourKnown = !activeStaffRes.error
  const unpaid: string[] = []
  if (activeStaff.length) {
    try {
      const paid = await payForSheets(businessId, activeStaff.map(t => ({
        staff_member_id: t.staff_member_id, staff_id: t.staff_id, clock_in: t.clock_in as string, pay_rate_cents: t.pay_rate_cents,
        hours_worked: Math.max(0, (now.getTime() - new Date(t.clock_in as string).getTime()) / 3600000),
      })), await resolveBusinessTimezone(businessId))
      labourCostSoFar = paid.total / 100
      if (paid.unknown) labourKnown = false
      paid.cents.forEach((c, k) => { if (c === null) unpaid.push(nameFor(activeStaff[k]) ?? 'Someone on the clock') })
    } catch (e) {
      console.error('[labour-realtime] pay rates could not be read:', (e as Error).message)
      labourKnown = false
    }
  }
  const revenueToday = snapshot.revenue
  const labourPct = revenueToday > 0 ? (labourCostSoFar / revenueToday) * 100 : 0

  return {
    labour_pct: Math.round(labourPct * 10) / 10,
    active_staff_count: activeStaff.length,
    active_staff_names: names,
    cost_so_far: Math.round(labourCostSoFar * 100) / 100,
    revenue_today: Math.round(revenueToday * 100) / 100,
    threshold_pct: threshold,
    target_pct: targetPct,
    // Holds either way: a known part that is already over the line only goes further over.
    over_threshold: labourPct > threshold,
    labour_known: labourKnown,
    unpaid_rate_names: unpaid,
  }
}
