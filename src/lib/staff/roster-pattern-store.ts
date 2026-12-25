/**
 * TEAM-5 — keeping and filling repeating patterns. Kept in staff_members.custom_fields.pattern: a staff login can read its own row and cannot write
 * it. Filling writes drafts only (changeDraft refuses a published week). Saving one fills the next weeks. A daily job keeps them filled only
 * where the owner switched that on; staff see nothing until a week is published. Server only.
 */
import { randomUUID } from 'node:crypto'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { summariseRoster } from './roster'
import type { Author } from './roster-history'
import { fillWeek, mondayBefore, readPattern, shiftsIn, type Pattern } from './roster-pattern'
import { changeDraft } from './roster-store'
import { mondayOf } from './schedule-week'
import { loadPicture, person, reprice } from './shift-requests-store'
import { changeOwn } from './own-fields'
import { shiftsElsewhere } from './sites'

export const WEEKS_AHEAD = 4
export interface FillReport { weeks: Array<{ week: string; added: number; taken_off: number; skipped: Array<{ day: string; why: string }>; /** Why nothing was done here at all. */ left: string | null }> }

export async function savePattern(businessId: string, staffId: string, pattern: Pattern | null): Promise<string | null> {
  return changeOwn(businessId, staffId, () => ({ json: { pattern } }))
}
export async function loadPatterns(businessId: string): Promise<Array<{ staff_id: string; pattern: Pattern }>> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,custom_fields').eq('business_id', businessId).eq('status', 'active').order('id').limit(300)
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return ((data ?? []) as Array<{ id: string; custom_fields: unknown }>).flatMap(r => { const pattern = readPattern(r.custom_fields); return pattern ? [{ staff_id: r.id, pattern }] : [] })
}

/** Fill `weeks` weeks from this one (or from when the pattern starts). `clearing` = the pattern is gone, so only its untouched shifts come off. */
export async function fillPattern(businessId: string, staffId: string, p: Pattern, o: { weeks: number; by: Author; onlyNew?: boolean; clearing?: boolean; now?: Date }): Promise<FillReport> {
  const who = await person(businessId, staffId), out: FillReport = { weeks: [] }
  if (!who) return out
  const first = await loadPicture(businessId, undefined, undefined, o.now), today = first.today, tz = first.timezone, thisWeek = mondayOf(today), begins = mondayBefore(p.start)
  let from = !o.clearing && begins > thisWeek ? begins : thisWeek
  const last = addDaysYmd(o.onlyNew ? thisWeek : from, (o.weeks - 1) * 7)
  if (o.onlyNew && p.filled_to && addDaysYmd(p.filled_to, 7) > from) from = addDaysYmd(p.filled_to, 7)
  for (let week = from; week <= last; week = addDaysYmd(week, 7)) {
    if (!o.clearing && p.end && week > p.end) break
    const [pic, away] = await Promise.all([loadPicture(businessId, week, addDaysYmd(week, 6), o.now), shiftsElsewhere(businessId, week, tz, p.outlet_id)])
    const near = [...pic.days.shifts, ...away.filter(a => !pic.days.shifts.some(s => s.id === a.id))]
    const line: FillReport['weeks'][number] = { week, added: 0, taken_off: 0, skipped: [], left: null }
    const wanted = o.clearing ? [] : await (async () => { const all = shiftsIn(p, week, who, randomUUID), other = near.filter(n => !all.some(s => s.staff_member_id === n.staff_member_id && s.start_time.slice(0, 16) === n.start_time.slice(0, 16))); return Promise.all(all.map(s => reprice(businessId, s, [...other, ...all]))) })()
    const r = await changeDraft(supabaseAdmin, businessId, week, tz, p.outlet_id, shifts => {
      const f = fillWeek(shifts, wanted, staffId, week === thisWeek ? addDaysYmd(today, 1) : today, { ...pic, shifts: near })
      line.added = f.added.length; line.taken_off = f.taken_off; line.skipped = f.skipped
      return f.shifts
    }, s => { const t = summariseRoster(s, { timezone: tz }); return { total_hours: t.total_hours, total_cost_cents: t.total_cost_cents } }, o.by)
    if (!r.ok) { line.added = 0; line.taken_off = 0; line.skipped = []; line.left = r.error }
    out.weeks.push(line)
  }
  if (!o.clearing && out.weeks.length) {
    const to = out.weeks[out.weeks.length - 1].week
    if (!p.filled_to || to > p.filled_to) { const err = await savePattern(businessId, staffId, { ...p, filled_to: to }); if (err) throw new Error('the pattern was filled but not marked as filled: ' + err) }
  }
  return out
}

const readSwitch = (raw: unknown) => ({ on: (raw as { on?: unknown } | null)?.on === true })
/** "Keep patterns filled by itself". Off until the owner switches it on. */
export const patternsOn = async (businessId: string): Promise<boolean> => readSwitch((await loadDoc(businessId, 'roster_patterns')).config).on
export const setPatternsOn = async (businessId: string, on: boolean): Promise<void> => { await mutateDoc(businessId, 'roster_patterns', readSwitch, () => ({ doc: { on } })) }

/** Daily, only where the owner switched it on: every pattern filled four weeks ahead. Weeks already filled once are left alone, so a shift the owner took off does not come back. */
export async function keepPatternsFilled(now = new Date()): Promise<{ people: number; added: number; failed: string[] }> {
  const { data: on, error: onErr } = await supabaseAdmin.from('agent_settings').select('business_id').eq('agent_type', 'roster_patterns').eq('config->>on', 'true').order('business_id').limit(1000)
  if (onErr) throw new Error('agent_settings read failed: ' + onErr.message)
  const venues = [...new Set(((on ?? []) as Array<{ business_id: string }>).map(r => r.business_id))]
  if (!venues.length) return { people: 0, added: 0, failed: [] }
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,business_id,custom_fields').in('business_id', venues).eq('status', 'active').not('custom_fields->pattern', 'is', null).order('id').limit(1000)
  if (error) throw new Error('staff_members read failed: ' + error.message)
  const out = { people: 0, added: 0, failed: [] as string[] }
  for (const r of (data ?? []) as Array<{ id: string; business_id: string | null; custom_fields: unknown }>) {
    const p = readPattern(r.custom_fields)
    if (!p || !r.business_id) continue
    out.people++
    try { out.added += (await fillPattern(r.business_id, r.id, p, { weeks: WEEKS_AHEAD, onlyNew: true, by: { user_id: null, name: 'Repeating pattern' }, now })).weeks.reduce((t, w) => t + w.added, 0) } catch (e) { out.failed.push(`${r.id}: ${e instanceof Error ? e.message : String(e)}`) }
  }
  return out
}
