/** TEAM-5 — reads and writes the auto-roster document. Server only; the caller has checked the business. */
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { normaliseAuto, noticed, slim, type AutoRoster, type Build, type Noticed } from './auto-roster'
import { usableShifts } from './roster-shape'
import type { DraftWeek } from './scheduler-load'

export const loadAuto = async (bid: string): Promise<AutoRoster> => normaliseAuto((await loadDoc(bid, 'auto_roster')).config)
export async function changeAuto(bid: string, change: (a: AutoRoster) => AutoRoster): Promise<AutoRoster> {
  return (await mutateDoc<AutoRoster>(bid, 'auto_roster', normaliseAuto, cur => ({ doc: normaliseAuto(change(cur)) }))).doc
}
export function buildOf(d: DraftWeek, how: Build['how'], at: string, savedAt: string | null): Build {
  return { week: d.week_start, outlet: d.outlet_id, at, how, shifts: slim(d.shifts), gaps: d.gaps.map(({ date, from, to, short_by, why }) => ({ date, from, to, short_by, why })), warnings: d.warnings, reasoning: d.reasoning, saved_at: savedAt }
}
/** One build a week and site: the newest is the one the owner is looking at. */
export const withBuild = (a: AutoRoster, b: Build): AutoRoster => ({ ...a, builds: [...a.builds.filter(x => x.week !== b.week || x.outlet !== b.outlet), b].sort((x, y) => x.week.localeCompare(y.week)) })

/** What the owner usually changes, from Aria's drafts beside the weeks as published. Weeks nobody published say nothing. */
export async function loadNoticed(bid: string, a: AutoRoster, tz: string): Promise<Noticed[]> {
  const builds = a.builds.filter(b => !b.published_by_aria)
  if (!builds.length) return []
  const { data, error } = await supabaseAdmin.from('pos_rosters').select('outlet_id,week_start,shifts,published,status').eq('business_id', bid).in('week_start', [...new Set(builds.map(b => b.week))])
  if (error) throw new Error('pos_rosters read failed: ' + error.message)
  const rows = (data ?? []) as Array<{ outlet_id: string | null; week_start: string; shifts: unknown; published: boolean | null; status: string | null }>
  return noticed(builds.flatMap(b => {
    const r = rows.find(x => x.week_start === b.week && (x.outlet_id === b.outlet || !b.outlet) && (x.published === true || x.status === 'published'))
    return r ? [{ drafted: b.shifts, final: slim(usableShifts(r.shifts, tz).shifts) }] : []
  }))
}
/** The ones to use: only when the owner said to, and never one they said no to. */
export const inUse = (a: AutoRoster, all: Noticed[]): Noticed[] => (a.learn ? all.filter(n => !a.learn_off.includes(n.key)) : [])
