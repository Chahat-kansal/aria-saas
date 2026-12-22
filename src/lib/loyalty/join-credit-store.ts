/** STEAL-1 P1 — reads for join-credit.ts. Every query is scoped by business_id and checks its error. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadExtras } from './extras-settings'
import { buildJoinReport, decideCredit, MAX_SHIFT_HOURS, type JoinCredit, type JoinReport, type MemberRow, type ShiftRow } from './join-credit'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Somebody is standing at the counter: past this, the member is saved without a credit. */
const CREDIT_BUDGET_MS = 1_200

async function resolveNow(businessId: string, channel: 'till' | 'kiosk', tillClaim: string | null): Promise<JoinCredit | null> {
  const extras = await loadExtras(businessId)
  if (!extras.join_credit.enabled) return null
  const now = new Date()
  let tillUser: { id: string; staff_member_id: string | null } | null = null
  let openShifts: ShiftRow[] = []
  if (channel === 'till' && tillClaim) {
    if (UUID_RE.test(tillClaim)) {
      const { data, error } = await supabaseAdmin.from('pos_users').select('id, staff_member_id')
        .eq('id', tillClaim).eq('business_id', businessId).eq('is_active', true).maybeSingle()
      if (error) throw new Error(error.message)
      tillUser = data as typeof tillUser
    }
  } else {
    const { data, error } = await supabaseAdmin.from('pos_timesheets').select('staff_member_id, staff_id, clock_in')
      .eq('business_id', businessId).is('clock_out', null)
      .gte('clock_in', new Date(now.getTime() - MAX_SHIFT_HOURS * 3_600_000).toISOString()).limit(50)
    if (error) throw new Error(error.message)
    openShifts = (data ?? []) as ShiftRow[]
  }
  return decideCredit({ channel, tillUser, tillClaim, openShifts, now })
}

/**
 * The columns to spread into a new pos_customers row: `{ custom_fields: { join_credit } }`, or `{}`
 * when the owner has this off or it could not be worked out in time. NEVER THROWS and never waits past
 * its budget: a missing credit is a missing credit, not a reason a member could not join.
 */
export async function joinCreditFields(
  businessId: string, channel: 'till' | 'kiosk', tillClaim: unknown,
): Promise<{ custom_fields?: { join_credit: JoinCredit } }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const claim = typeof tillClaim === 'string' && tillClaim ? tillClaim : null
    const credit = await Promise.race([
      resolveNow(businessId, channel, claim),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), CREDIT_BUDGET_MS) }),
    ])
    return credit ? { custom_fields: { join_credit: credit } } : {}
  } catch (e) {
    console.error('[join-credit] not recorded (the member is still saved):', (e as Error).message)
    return {}
  } finally { if (timer) clearTimeout(timer) }
}

const PAGE = 1000

export async function loadJoinReport(businessId: string, days: number, tz?: string | null): Promise<JoinReport> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const members: MemberRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin.from('pos_customers').select('id, created_at, source, custom_fields')
      .eq('business_id', businessId).is('deleted_at', null).gte('created_at', since)
      .or('loyalty_identity_id.not.is.null,source.eq.instore-kiosk')
      .order('id').range(from, from + PAGE - 1)
    if (error) throw new Error('members: ' + error.message)
    members.push(...((data ?? []) as MemberRow[]))
    if ((data ?? []).length < PAGE) break
  }
  const sales: Array<{ customer_id: string; created_at: string }> = []
  for (let i = 0; i < members.length; i += 100) {
    const ids = members.slice(i, i + 100).map(m => m.id)
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabaseAdmin.from('pos_sales').select('customer_id, created_at')
        .eq('business_id', businessId).eq('status', 'completed').in('customer_id', ids).gte('created_at', since)
        .order('id').range(from, from + PAGE - 1)
      if (error) throw new Error('purchases: ' + error.message)
      sales.push(...((data ?? []) as typeof sales))
      if ((data ?? []).length < PAGE) break
    }
  }
  const [staffRes, tillRes] = await Promise.all([
    supabaseAdmin.from('staff_members').select('id, first_name, last_name, preferred_name').eq('business_id', businessId),
    supabaseAdmin.from('pos_users').select('id, name, display_name').eq('business_id', businessId),
  ])
  if (staffRes.error) throw new Error('staff: ' + staffRes.error.message)
  if (tillRes.error) throw new Error('till users: ' + tillRes.error.message)
  const names = new Map<string, string>()
  for (const s of (staffRes.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; preferred_name: string | null }>) {
    const n = [s.preferred_name || s.first_name, s.last_name].filter(Boolean).join(' ').trim()
    if (n) names.set('staff_member:' + s.id, n)
  }
  for (const u of (tillRes.data ?? []) as Array<{ id: string; name: string | null; display_name: string | null }>) {
    const n = (u.display_name || u.name || '').trim()
    if (n) names.set('pos_user:' + u.id, n)
  }
  return buildJoinReport(members, sales, names, tz)
}
