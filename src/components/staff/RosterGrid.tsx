'use client'
import Link from 'next/link'
import type { ShiftEntry } from '@/lib/staff/roster'
import ShiftCard from './ShiftCard'
import { clashesWithAvailability, unavailableOn, unavailableWindow, usableShifts, type AvailabilityRow } from '@/lib/staff/roster-shape'
import { awayWord } from '@/lib/staff/dayline'
import { venueToday } from '@/lib/staff/schedule-week'

interface StaffRow {
  id: string
  name: string
  position: string
  color: string
}

export interface LeaveRecord {
  staff_member_id: string
  start_date: string
  end_date: string
  leave_type: string
}

// ROSTER-ONE — the live table stores when someone CAN'T work (unavailable_from / unavailable_until /
// specific_date); it has no `available` column, so a two-hour window used to grey out the whole day.
export type AvailRow = AvailabilityRow

interface Props {
  weekDays: string[]
  staff: StaffRow[]
  shifts: ShiftEntry[]
  leave: LeaveRecord[]
  availability: AvailRow[]
  onCellClick: (staffId: string, day: string) => void
  onShiftEdit: (shift: ShiftEntry) => void
  onShiftDelete: (id: string) => void
  /** The venue's IANA zone, for which column is today. */
  timezone?: string | null
  /** The team is still being read: an empty list is not yet "no staff". */
  loading?: boolean
  /** TEAM-2 — only the owner reads "Away sick"; everyone else reads "On leave". The kind of leave is never on the roster. */
  owner?: boolean
}

function isInLeave(day: string, l: LeaveRecord) {
  return day >= l.start_date && day <= l.end_date
}

export default function RosterGrid({ weekDays, staff, shifts, leave, availability, onCellClick, onShiftEdit, onShiftDelete, timezone, loading, owner = false }: Props) {
  const shiftMap = new Map<string, ShiftEntry[]>()
  // ROSTER-ONE — an entry with no start time or person is left out here (the page says how many), never a crash.
  for (const s of usableShifts(shifts).shifts) {
    const key = `${s.staff_member_id}:${s.start_time.slice(0, 10)}`
    if (!shiftMap.has(key)) shiftMap.set(key, [])
    shiftMap.get(key)!.push(s)
  }

  const today = venueToday(timezone)

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[700px] border-collapse text-sm">
        <thead>
          <tr>
            <th className="text-left px-3 py-2 text-xs font-medium w-36 sticky left-0 z-10"
              style={{ background: 'var(--team-card, #13131a)', color: 'var(--team-quiet, rgba(255,255,255,0.55))', borderBottom: '1px solid var(--team-rule, rgba(255,255,255,0.08))' }}>
              Staff
            </th>
            {weekDays.map(day => {
              const label = new Date(day + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
              const isToday = day === today
              return (
                <th key={day} className="text-center px-2 py-2 text-xs font-medium"
                  style={{
                    background: isToday ? 'var(--team-accent-soft, rgba(127,184,151,0.1))' : 'var(--team-card, #13131a)',
                    color: isToday ? 'var(--team-accent, #7FB897)' : 'var(--team-quiet, rgba(255,255,255,0.55))',
                    borderBottom: '1px solid var(--team-rule, rgba(255,255,255,0.08))',
                    borderLeft: '1px solid var(--team-rule, rgba(255,255,255,0.06))',
                  }}>
                  {label}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {staff.length === 0 ? (
            <tr>
              <td colSpan={weekDays.length + 1} className="px-3 py-8 text-center text-sm" style={{ color: 'var(--team-quiet, rgba(255,255,255,0.5))' }}>
                {loading ? 'Loading your team…' : <>
                {/* FIX-MONEY-1 P6 — the empty state told the owner what to do but gave no way to do it. */}
                No active staff found.{' '}
                <Link href="/dashboard/staff" style={{ color: 'var(--team-accent, #7FB897)', textDecoration: 'underline' }}>Add staff members first.</Link>
                </>}
              </td>
            </tr>
          ) : staff.map((sm, rowIdx) => {
            const smLeave = leave.filter(l => l.staff_member_id === sm.id)
            const smAvail = availability.filter(a => a.staff_member_id === sm.id)
            const hasLeaveThisWeek = smLeave.some(l => weekDays.some(d => isInLeave(d, l)))
            const hasUnavailableDay = smAvail.some(a => weekDays.some(d => unavailableOn(a, d)))
            return (
              <tr key={sm.id} style={{ borderBottom: '1px solid var(--team-rule, rgba(255,255,255,0.05))', background: rowIdx % 2 === 0 ? 'transparent' : 'var(--team-card, rgba(255,255,255,0.01))' }}>
                <td className="px-3 py-2 sticky left-0 z-10" style={{ background: rowIdx % 2 === 0 ? 'var(--team-card, #0d0d14)' : 'var(--team-up, #0f0f16)' }}>
                  <div className="flex items-center gap-2">
                    <div data-own className="w-6 h-6 rounded-full flex items-center justify-center text-[color:var(--team-on-accent,#fff)] text-[10px] font-medium shrink-0"
                      style={{ background: sm.color ?? 'var(--team-accent, #6366f1)' }}>
                      {sm.name.split(' ').map(n => n[0]).join('').slice(0, 2)}
                    </div>
                    <div>
                      <div className="font-medium text-[color:var(--team-ink,#fff)] text-xs flex items-center gap-0.5">
                        <span className="truncate max-w-[72px]">{sm.name.split(' ')[0]}</span>
                        {hasLeaveThisWeek && <span title="On leave this week" style={{ fontSize: 10, lineHeight: 1 }}>🏖</span>}
                        {!hasLeaveThisWeek && hasUnavailableDay && <span title="Has unavailable day this week" style={{ fontSize: 10, lineHeight: 1 }}>🕐</span>}
                      </div>
                      <div className="text-[10px] truncate max-w-[90px]" style={{ color: 'var(--team-quiet, rgba(255,255,255,0.55))' }}>{sm.position}</div>
                    </div>
                  </div>
                </td>
                {weekDays.map(day => {
                  const key = `${sm.id}:${day}`
                  const dayShifts = shiftMap.get(key) ?? []
                  const isToday = day === today
                  const activeLeave = smLeave.find(l => isInLeave(day, l))
                  const unavailRow = smAvail.find(a => unavailableOn(a, day))
                  const unavailTime = unavailRow ? unavailableWindow(unavailRow) : null
                  const clash = dayShifts.some(s => smAvail.some(a => clashesWithAvailability(a, s.start_time, s.end_time)))
                  const hasShifts = dayShifts.length > 0

                  let cellBg = isToday ? 'var(--team-accent-soft, rgba(127,184,151,0.04))' : 'transparent'
                  let borderLeft = '1px solid var(--team-rule, rgba(255,255,255,0.06))'
                  if (activeLeave) {
                    cellBg = 'var(--team-warn-soft, rgba(245,158,11,0.15))'
                    borderLeft = hasShifts ? '2px solid rgba(239,68,68,0.7)' : '1px solid rgba(245,158,11,0.35)'
                  } else if (unavailRow) {
                    cellBg = 'repeating-linear-gradient(45deg,transparent,transparent 4px,var(--team-line, rgba(107,114,128,0.1)) 4px,var(--team-line, rgba(107,114,128,0.1)) 8px)'
                  }

                  return (
                    <td key={day}
                      onClick={() => onCellClick(sm.id, day)}
                      className="px-1 py-1 align-top cursor-pointer"
                      style={{ minWidth: '90px', verticalAlign: 'top', borderLeft, background: cellBg }}
                      title={activeLeave
                        ? `${sm.name.split(' ')[0]}: ${awayWord(activeLeave.leave_type, owner).toLowerCase()}`
                        : unavailRow ? `${sm.name.split(' ')[0]}: unavailable${unavailTime ? ' ' + unavailTime : ''}`
                        : `Add shift for ${sm.name}`}>
                      {activeLeave && (
                        <div className="text-[9px] font-medium px-1 py-0.5 mb-0.5 rounded" style={{ color: 'var(--team-warn, #F59E0B)', background: 'var(--team-warn-soft, rgba(245,158,11,0.2))', display: 'inline-block' }}>
                          {awayWord(activeLeave.leave_type, owner)}
                        </div>
                      )}
                      {!activeLeave && unavailRow && (
                        <div className="text-[9px] px-1 mb-0.5" style={{ color: 'var(--team-quiet, rgba(107,114,128,0.7))' }}>unavail{unavailTime ? ' ' + unavailTime : ''}</div>
                      )}
                      {dayShifts.map(s => (
                        <ShiftCard key={s.id} shift={s} onEdit={onShiftEdit} onDelete={onShiftDelete} />
                      ))}
                      {!hasShifts && !activeLeave && !unavailRow && (
                        <div className="h-10 rounded flex items-center justify-center text-[10px] opacity-0 hover:opacity-100 transition-opacity"
                          style={{ background: 'var(--team-up, rgba(255,255,255,0.04))', color: 'var(--team-quiet, rgba(255,255,255,0.5))' }}>
                          + Add
                        </div>
                      )}
                      {hasShifts && (activeLeave || clash) && (
                        <div className="text-[9px] mt-0.5 px-1" style={{ color: 'var(--team-bad, #ef4444)' }}>⚠ conflict</div>
                      )}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
