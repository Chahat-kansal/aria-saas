/** MB4 + G5 — reads the last five weeks, keeps the answers, and carries out a yes through the writers that already exist. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { addDaysYmd, businessToday, toAESTStart, toAESTWallClock } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { groupAsked, readAsked } from '@/lib/aria/ask/repeated-routine'
import { ROLE_TEMPLATES } from '@/lib/aria/agents/roles'
import { hireRole } from '@/lib/aria/agents/hire'
import { lateShifts } from '@/lib/staff/attention'
import { loadTeamDays } from '@/lib/staff/rostered'
import { loadCheckedDays } from '@/lib/staff/timesheet-check-load'
import { loadTeamRules, saveTeamRules } from '@/lib/staff/team-rules'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { recordEvent } from '@/lib/moat/recordEvent'
import { offersFrom, WEEKS, type Offer } from './standing-offer'

const DOC = 'standing_offers' as const
const REST_DAYS = 7
interface Answers { answered: Array<{ key: string; yes: boolean; at: string }> }
const normalise = (raw: unknown): Answers => ({ answered: Array.isArray((raw as Answers | null)?.answered) ? (raw as Answers).answered : [] })

/** The one offer to show, or none. A part that cannot be read offers nothing from it; the others still can. `manager` never sees what the owner asked in chat. */
export async function nextOffer(businessId: string, who: 'owner' | 'manager', now = new Date()): Promise<Offer | null> {
  const answered = normalise((await loadDoc(businessId, DOC)).config).answered
  // A no is not met with the next offer. The next one waits a week.
  if (answered.some(a => now.getTime() - Date.parse(a.at) < REST_DAYS * 86_400_000)) return null
  const tz = await resolveBusinessTimezone(businessId), today = businessToday(tz, now), from = addDaysYmd(today, -WEEKS * 7), since = toAESTStart(from, tz), dayOf = (iso: string) => toAESTWallClock(iso, tz).toISOString().slice(0, 10)
  const part = async <T>(what: string, none: T, f: () => Promise<T>): Promise<T> => { try { return await f() } catch (e) { console.error('[standing-offer]', what, 'not read:', (e as Error).message); return none } }
  const days = (what: string, q: PromiseLike<{ data: unknown; error: { message: string } | null }>, col: string) => part(what, [] as string[], async () => { const r = await q; if (r.error) throw new Error(r.error.message); return ((r.data ?? []) as Array<Record<string, string | null> & { generated_by_agent?: unknown }>).flatMap(x => (x[col] && x.source !== 'agent' && x.generated_by_agent !== true ? [dayOf(x[col]!)] : [])) })
  const jobs = await supabaseAdmin.from('aria_user_tasks').select('task_prompt, spec').eq('business_id', businessId).not('schedule', 'is', null).limit(200)
  if (jobs.error) throw new Error('standing jobs not read: ' + jobs.error.message) // what is already running would be offered again
  const [closes, orders, rosters, team, asked] = await Promise.all([
    days('till closes', allRows(supabaseAdmin.from('pos_cash_sessions').select('id, closed_at').eq('business_id', businessId).gte('closed_at', since).order('id')), 'closed_at'),
    days('orders', allRows(supabaseAdmin.from('pos_purchase_orders').select('id, created_at, source').eq('business_id', businessId).gte('created_at', since).order('id')), 'created_at'),
    days('rosters', allRows(supabaseAdmin.from('pos_rosters').select('id, created_at, generated_by_agent').eq('business_id', businessId).gte('created_at', since).order('id')), 'created_at'),
    part('clock-ins', { missed: [] as string[], on: true }, async () => {
      const [rules, d, c] = await Promise.all([loadTeamRules(businessId), loadTeamDays(businessId, from, addDaysYmd(today, -1), tz), loadCheckedDays(businessId, from, today, { now })])
      // Nobody clocks in here: an empty time clock is not somebody missing.
      return { on: rules.tell_owner_late, missed: c.sheets.length ? lateShifts(d.shifts.filter(s => s.published && s.staff_member_id), c.sheets, now.getTime(), tz).map(s => s.start_time) : [] }
    }),
    who === 'owner' ? part('questions', [] as Array<{ text: string; days: string[] }>, async () => groupAsked(await readAsked(businessId, tz)).map(g => ({ text: g.text, days: [...g.days] }))) : Promise.resolve([]),
  ])
  const rows = (jobs.data ?? []) as Array<{ task_prompt: string | null; spec: { role?: string } | null }>
  return offersFrom({ closes, orders, rosters, missed: team.missed, lateOn: team.on, asked, roles: new Set(rows.flatMap(r => (r.spec?.role ? [r.spec.role] : []))), prompts: new Set(rows.map(r => (r.task_prompt ?? '').toLowerCase())) }, new Set(answered.map(a => a.key)))[0] ?? null
}

/** A yes sets it up, then is kept; a no is only kept. What is set up is what was offered a moment ago, found again here, never what the page sent. */
export async function answerOffer(businessId: string, who: 'owner' | 'manager', key: string, yes: boolean, now = new Date()): Promise<{ ok: boolean; status: number; says: string }> {
  const offer = await nextOffer(businessId, who, now)
  if (offer?.key !== key) return { ok: false, status: 409, says: 'This has changed since you opened it. Nothing was set up.' }
  let says = 'Okay. You will not be asked this again.'
  if (yes) {
    const d = offer.does
    if ('role' in d) {
      const r = await hireRole(businessId, ROLE_TEMPLATES.find(x => x.id === d.role)!, d.schedule, offer.saw)
      if (!r.ok) return { ok: false, status: 500, says: 'That was not set up. Try again.' }
    } else if ('late' in d) {
      await saveTeamRules(businessId, { tell_owner_late: true })
    } else {
      const { data, error } = await supabaseAdmin.from('aria_user_tasks').insert({
        business_id: businessId, title: d.ask.slice(0, 120), task_prompt: d.ask, status: 'done', schedule: d.schedule, enabled: true, created_by: 'owner', notify_email: true,
        spec: { kind: 'report', draft: null, said: offer.saw.slice(0, 400) }, steps: [{ label: 'Set up from something you ask often', state: 'done' }],
      }).select('id').maybeSingle()
      if (error || !data) { console.error('[standing-offer] not set up:', error?.message ?? 'no row'); return { ok: false, status: 500, says: 'That was not set up. Try again.' } }
      await recordEvent({ business_id: businessId, entity_type: 'job', entity_id: data.id as string, event_type: 'job_created', actor: 'owner' })
    }
    says = 'late' in d ? 'Done. Your phone will tell you. Change it in Staff, Rules.' : 'Done. Pause or change it in Jobs.'
  }
  await mutateDoc<Answers>(businessId, DOC, normalise, a => ({ doc: { answered: [{ key, yes, at: now.toISOString() }, ...a.answered.filter(x => x.key !== key)].slice(0, 300) } }))
  return { ok: true, status: 200, says }
}
