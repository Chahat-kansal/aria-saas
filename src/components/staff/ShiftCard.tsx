'use client'
import type { ShiftEntry } from '@/lib/staff/roster'
import { ownInk, tint } from '@/lib/staff/schedule-look'

interface Props {
  shift: ShiftEntry
  onEdit: (shift: ShiftEntry) => void
  onDelete: (id: string) => void
  compact?: boolean
}

export default function ShiftCard({ shift, onEdit, onDelete, compact }: Props) {
  const start = String(shift.start_time ?? '').slice(11, 16) || '--:--'
  const end = String(shift.end_time ?? '').slice(11, 16) || '--:--'
  // ROSTER-ONE — no pay rate on file is not a $0 shift.
  const cost = shift.pay_flags?.includes('rate_unknown') ? 'No pay rate' : '$' + ((Number(shift.cost_cents) || 0) / 100).toFixed(0)
  const color = shift.staff_color ?? 'var(--team-accent, #6366f1)'

  return (
    <div
      className="rounded px-1.5 py-1 text-xs cursor-pointer group relative select-none mb-1"
      style={{ background: tint(color, 20), borderLeft: `3px solid ${color}` }}
      // TEAM-5 — the tap also reached the day cell behind, which opened a blank "Add shift" over this one: an edit made a second shift.
      onClick={e => { e.stopPropagation(); onEdit(shift) }}
    >
      {shift.ai_generated && (
        <span className="absolute top-0.5 right-4 text-[9px] opacity-60">✨</span>
      )}
      <div className="font-medium truncate" style={{ color: ownInk(color) }}>
        {/* TEAM-1 — their own answer */}
        {shift.declined_at ? <span title={shift.decline_reason ?? undefined} style={{ color: 'var(--team-bad, #F6A5A0)' }}>✗ can&apos;t: </span> : shift.confirmed_by_staff ? '✓ ' : ''}{String(shift.staff_name ?? '').split(' ')[0] || 'Staff'}
      </div>
      {!compact && (
        <>
          <div className="truncate" style={{ color: 'var(--team-quiet, rgba(255,255,255,0.5))' }}>{start}–{end}</div>
          <div style={{ color: 'var(--team-quiet, rgba(255,255,255,0.55))' }}>{cost} · {(Number(shift.hours) || 0).toFixed(1)}h</div>
        </>
      )}
      <button
        onClick={e => { e.stopPropagation(); onDelete(shift.id) }}
        type="button"
        aria-label={`Take ${shift.staff_name} off, ${start} to ${end}`}
        className="absolute top-0 right-0 text-[color:var(--team-bad,#fca5a5)] hover:text-[color:var(--team-bad,#f87171)] leading-none"
        style={{ minWidth: 28, minHeight: 28, fontSize: 14 }}
      >
        ✕
      </button>
    </div>
  )
}
