'use client'
import type { TimesheetEntry } from '@/lib/staff/timesheets'
import { venueDay, venueHm } from '@/lib/ui/venue-time'

interface Props {
  timesheets: TimesheetEntry[]
  onApprove: (id: string) => void
  onEdit: (id: string) => void
  approving: string | null
  timezone?: string | null
}

function statusBadge(t: TimesheetEntry) {
  if (t.approved) return 'bg-[var(--team-accent-soft,rgba(16,185,129,0.2))] text-[color:var(--team-ok,#34d399)]'
  if (!t.clock_out) return 'bg-[var(--team-warn-soft,rgba(234,179,8,0.2))] text-[color:var(--team-warn,#facc15)]'
  return 'bg-[var(--team-up,rgba(59,130,246,0.2))] text-[color:var(--team-quiet,#60a5fa)]'
}

function statusLabel(t: TimesheetEntry) {
  if (t.approved) return 'Approved'
  if (!t.clock_out) return 'Active'
  return 'Pending'
}

export default function TimesheetTable({ timesheets, onApprove, onEdit, approving, timezone }: Props) {
  if (!timesheets.length) {
    return (
      <div className="text-center py-12 text-sm" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
        No timesheet entries for this period.
      </div>
    )
  }

  return (
    <div className="m-table-cards overflow-x-auto rounded-lg" style={{ border: '1px solid var(--divider, rgba(232,237,231,0.04))' }}>
      <table className="w-full text-sm">
        <thead>
          <tr style={{ background: 'var(--bg-elevated, #1A2620)', borderBottom: '1px solid var(--divider, rgba(232,237,231,0.04))' }}>
            {['Staff', 'Date', 'Clock In', 'Clock Out', 'Break', 'Hours', 'Est. Pay', 'Status', ''].map(h => (
              <th key={h} className="text-left px-3 py-2.5 text-xs uppercase tracking-wide font-medium"
                style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {timesheets.map(t => (
            <tr key={t.id} style={{ borderBottom: '1px solid var(--divider, rgba(232,237,231,0.04))' }}>
              <td data-label="Staff" className="px-3 py-2.5 font-medium">{t.staff_name}</td>
              <td data-label="Date" className="px-3 py-2.5" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
                {venueDay(t.clock_in, timezone, { day: 'numeric', month: 'short' })}
              </td>
              <td data-label="Clock in" className="px-3 py-2.5">{venueHm(t.clock_in, timezone)}</td>
              <td data-label="Clock out" className="px-3 py-2.5">
                {t.clock_out ? venueHm(t.clock_out, timezone) : <span className="text-[color:var(--team-warn,#facc15)]">Active</span>}
              </td>
              <td data-label="Break" className="px-3 py-2.5" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>{t.break_minutes}m</td>
              <td data-label="Hours" className="px-3 py-2.5 font-medium">{t.hours_worked > 0 ? `${t.hours_worked.toFixed(1)}h` : '—'}</td>
              <td data-label="Est. pay" className="px-3 py-2.5">
                {t.total_pay_cents ? `$${(t.total_pay_cents / 100).toFixed(2)}` : '—'}
              </td>
              <td data-label="Status" className="px-3 py-2.5">
                <span className={`text-xs px-2 py-0.5 rounded ${statusBadge(t)}`}>{statusLabel(t)}</span>
              </td>
              <td className="px-3 py-2.5">
                <div className="flex gap-1">
                  {!t.approved && t.clock_out && (
                    <button onClick={() => onApprove(t.id)} disabled={approving === t.id}
                      className="text-xs px-2 py-1 rounded text-[color:var(--team-on-accent,#fff)] disabled:opacity-50"
                      style={{ background: 'var(--team-accent, #2D5240)' }}>
                      {approving === t.id ? '…' : 'Approve'}
                    </button>
                  )}
                  {!t.approved && (
                    <button onClick={() => onEdit(t.id)}
                      className="text-xs px-2 py-1 rounded"
                      style={{ background: 'var(--bg-surface, #0D1510)', border: '1px solid var(--divider, rgba(232,237,231,0.04))', color: 'var(--text-secondary, #A8B5A8)' }}>
                      Edit
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
