'use client'
import { useState } from 'react'
import type { ShiftEntry } from '@/lib/staff/roster'
import { finishDay } from '@/lib/staff/roster-shape'
import { whyOf } from '@/lib/staff/auto-roster'

interface StaffOption { id: string; first_name: string; last_name: string; color: string; position: string }
interface AreaOption { id: string; name: string }

interface Props {
  initialShift?: Partial<ShiftEntry>
  day: string
  staff: StaffOption[]
  areas: AreaOption[]
  onSave: (shift: Omit<ShiftEntry, 'cost_cents' | 'hours'>) => void
  onClose: () => void
}

const INP = "w-full px-3 py-2 rounded-lg text-sm outline-none"
const INP_STYLE = { background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: '#fff' }

export default function ShiftModal({ initialShift, day, staff, areas, onSave, onClose }: Props) {
  const [staffId, setStaffId] = useState(initialShift?.staff_member_id ?? '')
  const [startTime, setStartTime] = useState(initialShift?.start_time?.slice(11, 16) ?? '09:00')
  const [endTime, setEndTime] = useState(initialShift?.end_time?.slice(11, 16) ?? '17:00')
  const [breakMins, setBreakMins] = useState(String(initialShift?.break_minutes ?? 30))
  const [breakAt, setBreakAt] = useState(initialShift?.break_at ?? '')
  const [areaId, setAreaId] = useState(initialShift?.area_id ?? '')
  const [notes, setNotes] = useState(initialShift?.notes ?? '')
  const [jobs, setJobs] = useState((initialShift?.tasks ?? []).filter(t => !t.list).map(t => t.title).join('\n'))

  const why = initialShift?.staff_member_id && initialShift.start_time && initialShift.end_time ? whyOf(initialShift as ShiftEntry) : null
  const endDay = finishDay(day, startTime, endTime)
  const startMs = new Date(`${day}T${startTime}`).getTime()
  const endMs = new Date(`${endDay}T${endTime}`).getTime()
  const diffHours = Math.max(0, (endMs - startMs) / 3600_000 - (Number(breakMins) || 0) / 60)

  const handleSave = () => {
    if (!staffId || !startTime || !endTime || startTime === endTime) return
    const sm = staff.find(s => s.id === staffId)
    const area = areas.find(a => a.id === areaId)
    onSave({
      id: initialShift?.id ?? crypto.randomUUID(),
      staff_member_id: staffId,
      staff_name: sm ? `${sm.first_name} ${sm.last_name}` : '',
      staff_color: sm?.color ?? '#6366f1',
      outlet_id: initialShift?.outlet_id ?? null,
      area_id: areaId || null,
      area_name: area?.name ?? null,
      role: sm?.position ?? null,
      start_time: `${day}T${startTime}:00`,
      end_time: `${endDay}T${endTime}:00`,
      break_minutes: Number(breakMins) || 0,
      break_at: Number(breakMins) > 0 && breakAt ? breakAt : null,
      notes: notes || null,
      // TEAM-1 — a job keeps its id when its words are unchanged, so one already ticked stays ticked.
      // TEAM-2 — ticks on a job list are kept as they are; only the jobs typed here change.
      tasks: [...(initialShift?.tasks ?? []).filter(t => t.list), ...jobs.split('\n').map(t => t.trim()).filter(Boolean).slice(0, 15).map(title => initialShift?.tasks?.find(t => !t.list && t.title === title) ?? { id: crypto.randomUUID(), title, done_at: null })],
      ai_generated: false,
      confirmed_by_staff: false,
      status: 'scheduled',
    })
  }

  return (
    <div className="fixed inset-0 flex items-center justify-center z-50 p-4" style={{ background: 'rgba(0,0,0,0.7)' }}>
      <div className="w-full max-w-md rounded-2xl p-5 space-y-4" style={{ background: '#1a2420', border: '1px solid rgba(255,255,255,0.1)' }}>
        <div className="flex justify-between items-baseline">
          <h2 className="text-base font-semibold text-white">
            {initialShift?.id ? 'Edit shift' : 'Add shift'} — {new Date(day + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'short' })}
          </h2>
          <button onClick={onClose} className="text-sm" style={{ color: 'rgba(255,255,255,0.55)' }}>✕</button>
        </div>

        {why && <p data-why style={{ margin: 0, padding: '10px 12px', borderRadius: 10, background: 'rgba(127,184,151,0.1)', color: '#CFE3D6', fontSize: 14, lineHeight: 1.5 }}><b>Why Aria put it here:</b> {why}</p>}
        <div className="space-y-3">
          <div>
            <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.5)' }}>Staff member</label>
            <select value={staffId} onChange={e => setStaffId(e.target.value)} className={INP} style={INP_STYLE}>
              <option value="" style={{ background: '#1a2420', color: '#fff' }}>Select staff…</option>
              {staff.map(s => <option key={s.id} value={s.id} style={{ background: '#1a2420', color: '#fff' }}>{s.first_name} {s.last_name} — {s.position}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.5)' }}>Start</label>
              <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} className={INP} style={INP_STYLE} />
            </div>
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.5)' }}>End</label>
              <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} className={INP} style={INP_STYLE} />
            </div>
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.5)' }}>Break (min)</label>
              <input type="number" value={breakMins} onChange={e => setBreakMins(e.target.value)} min="0" max="120" step="15" className={INP} style={INP_STYLE} />
            </div>
          </div>

          <p className="text-xs" style={{ color: 'rgba(255,255,255,0.55)' }}>{diffHours.toFixed(1)}h paid{endDay !== day ? ', finishes the next morning' : ''} · cost calculated on save</p>

          {Number(breakMins) > 0 && <div>
            <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.6)' }} htmlFor="shift-break-at">Break starts at (optional)</label>
            <input id="shift-break-at" type="time" value={breakAt} onChange={e => setBreakAt(e.target.value)} className={INP} style={{ ...INP_STYLE, minHeight: 44 }} />
          </div>}

          {areas.length > 0 && (
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.5)' }}>Area (optional)</label>
              <select value={areaId} onChange={e => setAreaId(e.target.value)} className={INP} style={INP_STYLE}>
                <option value="" style={{ background: '#1a2420', color: '#fff' }}>Any area</option>
                {areas.map(a => <option key={a.id} value={a.id} style={{ background: '#1a2420', color: '#fff' }}>{a.name}</option>)}
              </select>
            </div>
          )}

          <div>
            <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.5)' }}>Notes</label>
            <input type="text" value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. Opening duties" className={INP} style={INP_STYLE} />
          </div>
          <div>
            <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.6)' }} htmlFor="shift-jobs">Jobs for this shift, one per line</label>
            <textarea id="shift-jobs" value={jobs} onChange={e => setJobs(e.target.value)} rows={3} placeholder={'Check fridge temps\nRestock cups'} className={INP} style={INP_STYLE} />
          </div>
          {initialShift?.declined_at && <p className="text-sm" style={{ color: '#F6A5A0' }}>Can&apos;t work this shift{initialShift.decline_reason ? `: ${initialShift.decline_reason}` : ''}.</p>}
        </div>

        <div className="flex gap-2 pt-1">
          <button onClick={handleSave} disabled={!staffId || startTime === endTime}
            className="flex-1 py-2 rounded-xl text-sm font-medium transition-opacity disabled:opacity-40"
            style={{ background: '#2D5240', color: '#fff' }}>
            {initialShift?.id ? 'Update shift' : 'Add shift'}
          </button>
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-sm"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.5)' }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
