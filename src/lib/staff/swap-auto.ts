/**
 * TEAM-3 — swaps and offers that both people have agreed to, settled by the owner's own rule. OFF until the owner switches it on.
 * It goes through only when: the wages are known and rise by no more than the owner said, nobody passes 38 hours that week, and
 * whoever takes a shift with a job on it is down for that job. Anything else waits for the owner, exactly as before. Each one is
 * logged first. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { addDaysYmd } from '@/lib/date-au'
import { costChange } from './attention'
import { decideRequest, loadPicture, loadRequests } from './shift-requests-store'
import { hasJob } from './has-job'
import { mondayOf } from './schedule-week'
import { requestWords, stageOf, type ShiftRef } from './shift-requests'
import { loadTeamRules } from './team-rules'
import { whyNotFree } from './who-is-free'

/** true = it went through. false = it waits for the owner. */
export async function settleSwap(businessId: string, id: string): Promise<boolean> {
  const rules = await loadTeamRules(businessId)
  if (!rules.swap_auto) return false
  const today = (await loadPicture(businessId)).today, r = (await loadRequests(businessId, today)).find(x => x.id === id)
  if (!r || stageOf(r) !== 'owner' || r.detail.kind === 'claim' || !r.target_id) return false
  const cost = await costChange(businessId, r)
  if (!cost.known || cost.change === null || cost.change > rules.swap_auto_max_cents) return false
  const monday = mondayOf(r.detail.shift.start.slice(0, 10)), pic = await loadPicture(businessId, monday, addDaysYmd(monday, 6))
  const a = String(r.requester_id), b = String(r.target_id), giving = [r.detail.shift.shift_id, ...(r.detail.theirs ? [r.detail.theirs.shift_id] : [])]
  const takes: Array<[string, ShiftRef]> = [[b, r.detail.shift], ...(r.detail.theirs ? [[a, r.detail.theirs] as [string, ShiftRef]] : [])]
  if (takes.some(([who, s]) => whyNotFree(who, s.start, s.end, { ...pic, max_week_hours: 38 }, giving, s.break_minutes))) return false
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,position,staff_member_skills(staff_skills(name))').eq('business_id', businessId).in('id', [a, b])
  if (error) throw new Error('staff_members read failed: ' + error.message)
  const team = new Map(((data ?? []) as unknown as Array<{ id: string; first_name: string; last_name: string | null; preferred_name: string | null; position: string | null; staff_member_skills: Array<{ staff_skills: { name: string } | null }> | null }>).map(p => [p.id, p]))
  const can = (who: string, job: string | null) => { const p = team.get(who); return hasJob(job, { position: p?.position ?? null, skills: (p?.staff_member_skills ?? []).flatMap(k => (k.staff_skills?.name ? [k.staff_skills.name] : [])) }) }
  if (takes.some(([who, s]) => !can(who, s.role))) return false
  const name = (x: string | null) => { const p = x ? team.get(x) : undefined; return p ? `${p.preferred_name || p.first_name} ${p.last_name ?? ''}`.trim() : 'Someone' }
  const logged = await logAuditEvent(supabaseAdmin, { businessId, userId: null, action: 'team.swap_by_rule', resourceType: 'shift_swaps', resourceId: id, metadata: { what: requestWords(r, name), cost_change_cents: cost.change, limit_cents: rules.swap_auto_max_cents } })
  if (logged.error) return false
  return (await decideRequest(businessId, id, true)).ok
}
