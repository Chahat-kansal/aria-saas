/**
 * TEAM-7 — the open shifts on screen once Aria's list is exactly `want`: what build-openings.ts is about to store, worked out here so a build,
 * its Undo and its Redo show at once and not a second or more later, when the week has been read again. Pure. The same rules as the server's:
 * the owner's own, one staff can already see and one somebody has asked for stay. A row not stored yet has an id of its own until the next read.
 */
import { addDaysYmd } from '@/lib/date-au'
import type { DayLineData } from './dayline-load'
import type { Opening } from './scheduler'

type Row = DayLineData['open'][number]
export function openAfter(open: Row[], want: Opening[]): Row[] {
  const left = want.map(o => ({ start: `${o.date}T${o.start}`, end: `${o.end <= o.start ? addDaysYmd(o.date, 1) : o.date}T${o.end}` }))
  const kept = open.filter(r => {
    if (!r.built) return true
    const i = left.findIndex(o => r.start.startsWith(o.start) && r.end.startsWith(o.end)); if (i >= 0) { left.splice(i, 1); return true }
    return !r.unseen || r.asked > 0
  })
  return [...kept, ...left.map((o, i): Row => ({ id: `not-stored-${i}`, start: o.start + ':00', end: o.end + ':00', role: null, asked: 0, built: true, unseen: true }))].sort((a, b) => a.start.localeCompare(b.start))
}
