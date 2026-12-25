'use client'
/** TEAM-5 — the sheets for a shift and for a person, opened from every view of the schedule. */
import { paidHours, timesOf, dayShort } from '@/lib/staff/dayline'
import type { DayLineData } from '@/lib/staff/dayline-load'
import type { ShiftEntry } from '@/lib/staff/roster'
import { PersonSheet, priceOf, ShiftSheet } from './DayLineSheets'
import { PatternSheet, TimeOffSheet } from './RosterSheets'
import type { RosterTools } from './ShiftTools'
import type { RuleBreach } from './RosterRuleCheck'

export type OpenSheet = { k: 'shift'; id: string; give?: boolean } | { k: 'person'; id: string } | { k: 'off'; id: string; day: string } | { k: 'pattern'; id: string }
export default function ScheduleSheets({ sheet, set, data, days, day, shifts, breaches, site, areas, tools, hours, onChange, onEdit, onAdd, onReload }: {
  sheet: OpenSheet; set: (s: OpenSheet | null) => void; data: DayLineData; days: string[]; /** Where "Add a shift" and time off begin. */ day: string; shifts: ShiftEntry[]; breaches: RuleBreach[]; site: string | null; areas: Array<{ id: string; name: string }>; tools: RosterTools; hours: (id: string) => number
  onChange: (next: ShiftEntry[], said?: string) => void; onEdit: (s: ShiftEntry) => void; onAdd: (staffId: string, day: string) => void; onReload: (what: 'wants' | 'roster') => void
}) {
  const close = () => set(null), shift = sheet.k === 'shift' ? shifts.find(s => s.id === sheet.id) : undefined, p = sheet.k === 'shift' ? undefined : data.people.find(x => x.id === sheet.id)
  if (shift) return <ShiftSheet key={shift.id} shift={shift} start={sheet.k === 'shift' && sheet.give ? 'give' : undefined} data={data} shifts={shifts} breaches={breaches} week={days} site={site} areas={areas} tools={tools} onClose={close} onChange={(next, said) => { close(); onChange(next, said) }} onMore={() => { close(); onEdit(shift) }} />
  if (!p) return null
  if (sheet.k === 'off') return <TimeOffSheet p={p} day={sheet.day} shifts={shifts} owner={data.owner} tools={tools} onClose={close} />
  if (sheet.k === 'pattern') return <PatternSheet p={p} week={days[0]} today={data.today} shifts={shifts} site={site} tools={tools} onClose={close} />
  const fix = async (s: ShiftEntry, said: string) => { const was = shifts.find(x => x.id === s.id)!, c = data.pay ? await priceOf(was, s) : null, now = data.pay ? { ...s, cost_cents: c?.now ?? 0 } : s; onChange(shifts.map(x => (x.id === s.id ? now : x)), `${said} ${dayShort(s.start_time.slice(0, 10))}, ${timesOf(s)}, ${paidHours(s)} paid hours. Not saved yet.`) }
  return <PersonSheet key={p.id + JSON.stringify(p.wants)} p={p} hours={hours(p.id)} count={shifts.filter(s => s.staff_member_id === p.id && !s.absent).length} data={data} shifts={shifts} breaches={breaches} onClose={close} onShift={(s, give) => set({ k: 'shift', id: s.id, give })} onAdd={() => { close(); onAdd(p.id, day) }}
    onOff={p.gone ? null : () => set({ k: 'off', id: p.id, day })} onPattern={p.gone ? null : () => set({ k: 'pattern', id: p.id })} onFix={(s, said) => void fix(s, said)} onWants={() => onReload('wants')} />
}
