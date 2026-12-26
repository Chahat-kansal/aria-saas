/**
 * TEAM-8 (bar 16) — what was done to a person's hours by somebody else, one line each, for the notice they get: what it was, what it is now,
 * who and why, in the same words as the timesheet's own history. Pure.
 */
import { claimsOn, type ClaimRow } from './hours-claims'
import { localWallClock } from './award-pay'
import { historyLines } from './timesheet-check-load'
import { groupEdits, type EditRow } from './timesheet-edits'
import { entriesOf } from './time-clock'

export interface HoursChange { staff_member_id: string; key: string; at: string; day: string; text: string }
interface Sheet extends ClaimRow { id: string; staff_member_id: string | null; clock_in: string }
const again = ' Look at your week and say if it is right.'

export function hoursChanges(sheets: Sheet[], edits: EditRow[], tz: string): HoursChange[] {
  const out: HoursChange[] = []
  for (const s of sheets) {
    if (!s.staff_member_id) continue
    const day = localWallClock(s.clock_in, tz).slice(0, 10)
    for (const e of entriesOf(s.allowances) as Array<{ type?: string; at?: string }>) {
      if ((e.type !== 'edit' && e.type !== 'added') || !e.at) continue
      const text = historyLines([e], tz)[0]
      if (text) out.push({ staff_member_id: s.staff_member_id, key: `${s.id}|${e.at}`, at: e.at, day, text: text + again })
    }
    for (const c of claimsOn(s)) if (c.state === 'kept') { const at = (entriesOf(s.allowances) as Array<{ type?: string; about?: string; at?: string }>).find(x => x.type === 'wrong_answer' && x.about === c.at)?.at ?? c.at; out.push({ staff_member_id: s.staff_member_id, key: `${s.id}|${c.at}|kept`, at, day: c.day, text: `${c.by_name ?? 'The owner'} looked and kept your hours as they were: “${c.answer}”` }) }
  }
  // What a timesheet cannot say about itself: that it was removed, or corrected after its week was closed.
  for (const g of groupEdits(edits)) {
    const r = g[0], gone = g.find(x => x.field === 'removed'), get = (f: string, side: 'old_value' | 'new_value') => g.find(x => x.field === 'correction_' + f)?.[side] ?? null, who = r.edited_by_name ?? 'The owner', why = r.reason ? ` Why: ${r.reason}` : ''
    if (!r.staff_member_id) continue
    const base = { staff_member_id: r.staff_member_id, key: `${r.timesheet_id ?? 'none'}|${r.edited_at}`, at: r.edited_at }
    if (gone) { const [d, ...rest] = String(gone.old_value ?? '').split(' '); out.push({ ...base, day: d, text: `${who} removed this entry: ${rest.join(' ')}.${why}${again}` }); continue }
    // Added by hand with no reason: the timesheet carries no entry of its own for it.
    const added = g.find(x => x.field === 'added'), sheet = added && sheets.find(s => s.id === r.timesheet_id)
    if (sheet && !out.some(o => o.key.startsWith(sheet.id + '|') && Date.parse(o.at) === Date.parse(r.edited_at))) { out.push({ ...base, day: localWallClock(sheet.clock_in, tz).slice(0, 10), text: `${who} added these hours by hand.${why}${again}` }); continue }
    const now = get('clock_in', 'new_value'), was = get('clock_in', 'old_value')
    if (!now) continue
    const hm = (v: string | null) => (v ? localWallClock(v, tz).slice(11, 16) : 'none'), say = (side: 'old_value' | 'new_value') => `${hm(get('clock_in', side))} to ${hm(get('clock_out', side))}, break ${Number(get('break_minutes', side)) || 0} min`
    out.push({ ...base, day: localWallClock(now, tz).slice(0, 10), text: `${who} corrected these hours after the week was closed: ${was ? say('old_value') : 'nothing on record'} is now ${say('new_value')}.${why}` })
  }
  return out
}
