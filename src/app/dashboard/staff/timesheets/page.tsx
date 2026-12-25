'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { useEffect, useRef, useState, useCallback } from 'react'
import { TimesheetReview } from '@/components/staff/TimesheetReview'
import TimesheetExport from '@/components/staff/TimesheetExport'
import { Timecard } from '@/components/staff/Timecard'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { venueMonday } from '@/lib/staff/schedule-week'
import { addDaysYmd } from '@/lib/date-au'
import { venueDay, venueHm } from '@/lib/ui/venue-time'

const C = { bg: 'var(--bg-base)', card: 'var(--bg-surface)', elevated: 'var(--bg-elevated)', text: 'var(--text-primary,#E8EDE7)', muted: 'var(--text-secondary,#A8B5A8)', green: 'var(--team-ok, #7FB897)', darkGreen: 'var(--team-accent, #2D5240)', border: 'var(--divider,rgba(232,237,231,0.08))', red: 'var(--team-bad, #ef4444)', amber: 'var(--team-warn, #f59e0b)' }
const INP: React.CSSProperties = { background: C.elevated, border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 12px', color: C.text, fontSize: 13, outline: 'none' }

interface Timesheet {
  id: string; staff_member_id: string | null; staff_name: string
  clock_in: string; clock_out: string | null; break_minutes: number
  break_type: string; hours_worked: number | null; pay_rate_cents: number
  total_pay_cents: number; is_overtime: boolean; overtime_cents: number
  award_pay_cents?: number | null; issues?: number
  notes: string | null; approved: boolean; approved_by: string | null; status: string
}

// FIX-ROUND-5 P2 sibling sweep — was local time rendered as a UTC date: before ~10–11 am on an
// Australian Monday it returned the PREVIOUS week's Monday. Now the venue's Monday (lib/staff/schedule-week).
function getMondayOf(date: Date, tz?: string | null) {
  return venueMonday(tz, date)
}
function fmtHours(h: number) { return `${Math.floor(h)}h ${Math.round((h % 1) * 60)}m` }

export default function TimesheetsPage() {
  const { business } = useBusinessContext()
  const venueTz = (business as unknown as { timezone?: string | null } | null)?.timezone ?? null
  const [weekStart, setWeekStart] = useState(() => getMondayOf(new Date(), venueTz))
  const [timesheets, setTimesheets] = useState<Timesheet[]>([])
  const [loading, setLoading] = useState(true)
  const [showAddForm, setShowAddForm] = useState(false)
  const [staffList, setStaffList] = useState<Array<{ id: string; first_name: string; last_name: string }>>([])
  const [form, setForm] = useState({ staff_member_id: '', clock_in_date: '', clock_in_time: '09:00', clock_out_time: '17:00', break_minutes: 30, break_type: 'unpaid', notes: '' })
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [stamp, setStamp] = useState(0)
  // TEAM-1 — "Check" on the Staff page opens the week that needs it.
  useEffect(() => { const w = new URLSearchParams(window.location.search).get('week'); if (w && /^\d{4}-\d{2}-\d{2}$/.test(w)) setWeekStart(w) }, [])
  // TEAM-7 — ?person=<staff id> (or ?staff=) opens that person's timecard for the week in the address, instead of the list.
  const [person, setPerson] = useState<string | null>(null), [addressRead, setAddressRead] = useState(false)
  useEffect(() => { const q = new URLSearchParams(window.location.search); setPerson(q.get('person') || q.get('staff') || null); setAddressRead(true) }, [])
  // The week shown is kept in the address, so a link copied from here, or the way back from a timecard, opens the same week.
  const showWeek = (w: string) => { setWeekStart(w); window.history.replaceState(null, '', `${window.location.pathname}?week=${w}`) }

  const want = useRef(weekStart); want.current = weekStart
  const read = useReader()
  const load = useCallback(async () => {
    try {
      const j = await read<{ timesheets?: typeof timesheets }>(`/api/staff/timesheets?week_start=${weekStart}`, { what: 'timesheets', quiet: true })
      if (want.current !== weekStart) return // a slow answer for a week already left
      setTimesheets(j.timesheets ?? []); setFailed(false)
    } catch { if (want.current !== weekStart) return; setTimesheets([]); setFailed(true) }
    setLoading(false); setStamp(s => s + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- timesheets is only named for its type
  }, [weekStart, read])

  useEffect(() => { setLoading(true); setTimesheets([]) }, [weekStart])
  useEffect(() => { void load() }, [load])
  useOnDataChanged(() => void load())

  useEffect(() => {
    read<{ members?: typeof staffList }>('/api/staff/members?status=active', { what: 'your team' }).then(d => setStaffList(d.members ?? [])).catch(() => { /* said as a toast */ })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- staffList is only named for its type
  }, [read])

  const saveManual = async () => {
    if (!form.staff_member_id || !form.clock_in_date) return
    setSaving(true)
    const clockIn = `${form.clock_in_date}T${form.clock_in_time}:00`
    // A clock-out earlier than the clock-in is a shift that ran past midnight.
    const outDate = form.clock_out_time <= form.clock_in_time ? addDaysYmd(form.clock_in_date, 1) : form.clock_in_date
    const clockOut = `${outDate}T${form.clock_out_time}:00`
    const r = await saveFetch('/api/staff/timesheets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staff_member_id: form.staff_member_id, clock_in: clockIn, clock_out: clockOut, break_minutes: form.break_minutes, break_type: form.break_type, notes: form.notes }),
    })
    setSaving(false)
    if (!r.ok) return // keep what was typed
    setShowAddForm(false); load()
    setForm({ staff_member_id: '', clock_in_date: '', clock_in_time: '09:00', clock_out_time: '17:00', break_minutes: 30, break_type: 'unpaid', notes: '' })
  }

  const deleteSheet = async (id: string) => {
    if (!confirm('Delete this timesheet?')) return
    if (!(await saveFetch(`/api/staff/timesheets/${id}`, { method: 'DELETE' })).ok) return
    load()
  }

  const prevWeek = () => { const d = new Date(weekStart + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 7); showWeek(d.toISOString().slice(0, 10)) }
  const nextWeek = () => { const d = new Date(weekStart + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 7); showWeek(d.toISOString().slice(0, 10)) }

  const totalHours = timesheets.reduce((s, t) => s + (Number(t.hours_worked) || 0), 0)
  const totalPay = timesheets.reduce((s, t) => s + (t.award_pay_cents ?? 0), 0)
  const noRate = timesheets.filter(t => t.clock_out && t.award_pay_cents == null).length
  const activeCount = timesheets.filter(t => !t.clock_out).length
  const pendingCount = timesheets.filter(t => !t.approved && t.clock_out).length
  const overtimeCount = timesheets.filter(t => t.is_overtime).length

  const byStaff = timesheets.reduce((acc, t) => {
    const key = t.staff_name || 'Unknown'
    if (!acc[key]) acc[key] = { hours: 0, pay: 0, sheets: [] }
    acc[key].hours += Number(t.hours_worked) || 0
    acc[key].pay += t.award_pay_cents ?? 0
    acc[key].sheets.push(t)
    return acc
  }, {} as Record<string, { hours: number; pay: number; sheets: Timesheet[] }>)

  const weekEnd = (() => { const d = new Date(weekStart + 'T12:00:00Z'); d.setDate(d.getDate() + 6); return d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) })()

  // TEAM-7 (bars 22, 23) — one person's timecard takes the page; "Everyone this week" on it comes back to the list.
  if (person && addressRead) return <div className="m-pad" style={{ padding: '12px 20px', color: C.text, fontFamily: 'Inter, sans-serif' }}><Timecard staffId={person} week={weekStart} /></div>

  return (
    <div className="m-pad" style={{ padding: '12px 24px 24px', maxWidth: 1180, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      {/* Header. TEAM-7 — the title and the week share one line, and the check comes first, so a laptop shows the people to look at without scrolling. */}
      {/* On a phone the title, the week and the button each take their own line: side by side the button sat on the week's arrow. */}
      <style>{'@media (max-width:640px){.ts-head>div{flex:1 1 100%!important}.ts-head .ts-week{width:100%}.ts-head .ts-week>span{flex:1;min-width:0!important}}'}</style>
      <div className="ts-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Timesheets</h1>
          <div className="ts-week" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button onClick={prevWeek} style={{ ...INP, padding: '4px 10px', cursor: 'pointer' }}>‹</button>
            <span style={{ fontSize: 13, fontWeight: 500, minWidth: 180, textAlign: 'center' }}>
              {new Date(weekStart + 'T12:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })} – {weekEnd}
            </span>
            <button onClick={nextWeek} style={{ ...INP, padding: '4px 10px', cursor: 'pointer' }}>›</button>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button onClick={() => setShowAddForm(v => !v)} style={{ padding: '7px 16px', borderRadius: 8, background: C.darkGreen, color: 'var(--team-on-accent, #9AD0B2)', border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>+ Add entry</button>
        </div>
      </div>

      {/* TEAM-5 — the one place to approve: the clean ones together, the rest one at a time with what is wrong beside them. */}
      <div id="timesheet-check" style={{ scrollMarginTop: 80 }} />
      <TimesheetReview weekStart={weekStart} stamp={stamp} onChanged={() => void load()} />

      {business?.id && <TimesheetExport week={weekStart} />}

      {/* Summary stats */}
      <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 10, marginBottom: 20 }}>
        {[
          { label: 'Total hours', value: fmtHours(totalHours), color: C.green },
          { label: noRate ? `Labour cost, without ${noRate} shift${noRate > 1 ? 's' : ''} that have no rate` : 'Labour cost at award rates', value: `$${(totalPay / 100).toFixed(2)}`, color: C.text },
          { label: 'Active now', value: String(activeCount), color: 'var(--team-accent, #60a5fa)' },
          { label: 'Pending approval', value: String(pendingCount), color: pendingCount > 0 ? C.amber : C.muted },
          { label: 'Overtime shifts', value: String(overtimeCount), color: overtimeCount > 0 ? C.red : C.muted },
        ].map(({ label, value, color }) => (
          <div key={label} style={{ background: C.card, borderRadius: 12, padding: '12px 14px' }}>
            <div style={{ fontSize: 18, fontWeight: 700, fontFamily: 'var(--font-fraunces, Fraunces), serif', fontStyle: "italic", color }}>{failed || loading ? "—" : value}</div>
            <div style={{ fontSize: 11, color: C.muted, marginTop: 3 }}>{label}</div>
          </div>
        ))}
      </div>

      {/* Manual entry form */}
      {showAddForm && (
        <div style={{ background: 'color-mix(in srgb, var(--team-accent, #2D5240) 8%, transparent)', border: `1px solid color-mix(in srgb, ${C.green} 20%, transparent)`, borderRadius: 12, padding: 16, marginBottom: 16 }}>
          <p style={{ fontSize: 14, fontWeight: 600, color: C.green, marginBottom: 12 }}>Add timesheet entry</p>
          <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10, marginBottom: 10 }}>
            <div>
              <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Staff member</label>
              <select value={form.staff_member_id} onChange={e => setForm(f => ({ ...f, staff_member_id: e.target.value }))} style={{ ...INP, width: '100%' }}>
                <option value="" style={{ background: 'var(--team-field, #1a2420)' }}>Select staff…</option>
                {staffList.map(s => <option key={s.id} value={s.id} style={{ background: 'var(--team-field, #1a2420)' }}>{s.first_name} {s.last_name}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Date</label>
              <input type="date" value={form.clock_in_date} onChange={e => setForm(f => ({ ...f, clock_in_date: e.target.value }))} style={{ ...INP, width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Break type</label>
              <select value={form.break_type} onChange={e => setForm(f => ({ ...f, break_type: e.target.value }))} style={{ ...INP, width: '100%' }}>
                <option value="unpaid" style={{ background: 'var(--team-field, #1a2420)' }}>Unpaid break</option>
                <option value="paid" style={{ background: 'var(--team-field, #1a2420)' }}>Paid break</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Clock in</label>
              <input type="time" value={form.clock_in_time} onChange={e => setForm(f => ({ ...f, clock_in_time: e.target.value }))} style={{ ...INP, width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Clock out</label>
              <input type="time" value={form.clock_out_time} onChange={e => setForm(f => ({ ...f, clock_out_time: e.target.value }))} style={{ ...INP, width: '100%' }} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Break (mins)</label>
              <input type="number" value={form.break_minutes} onChange={e => setForm(f => ({ ...f, break_minutes: parseInt(e.target.value) || 0 }))} min={0} max={120} style={{ ...INP, width: '100%' }} />
            </div>
          </div>
          <div style={{ marginBottom: 10 }}>
            <label style={{ fontSize: 11, color: C.muted, display: 'block', marginBottom: 4 }}>Notes</label>
            <input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional notes…" style={{ ...INP, width: '100%' }} />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={saveManual} disabled={saving || !form.staff_member_id || !form.clock_in_date} style={{ padding: '8px 18px', borderRadius: 8, background: C.darkGreen, color: 'var(--team-on-accent, #9AD0B2)', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>Save entry</button>
            <button onClick={() => setShowAddForm(false)} style={{ padding: '8px 14px', borderRadius: 8, background: 'transparent', color: C.muted, border: `1px solid ${C.border}`, cursor: 'pointer', fontSize: 13 }}>Cancel</button>
          </div>
        </div>
      )}

      {/* Grouped by staff */}
      {loading ? <p style={{ color: C.muted }}>Loading…</p> : Object.keys(byStaff).length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px 0', color: C.muted }}>
          <p style={{ marginBottom: 8, fontSize: 15 }}>{failed ? 'The timesheets could not be loaded' : 'No timesheets for this week'}</p>
          <p style={{ fontSize: 13 }}>{failed ? 'Check your connection and reload the page. ' : ''}Staff clock in via the Staff Portal or POS terminal. You can also add entries manually.</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {Object.entries(byStaff).map(([name, data]) => (
            <div key={name} style={{ background: C.card, borderRadius: 14, overflow: 'hidden' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto auto auto', gap: 16, alignItems: 'center', padding: '12px 16px', background: 'color-mix(in srgb, var(--team-accent, #7FB897) 6%, transparent)', borderBottom: `1px solid ${C.border}` }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>{name}{data.sheets[0]?.staff_member_id && <a href={`/dashboard/staff/timecard?staff=${data.sheets[0].staff_member_id}&week=${weekStart}`} style={{ marginLeft: 10, fontWeight: 600, fontSize: 14, color: C.green, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>Timecard</a>}</span>
                <span style={{ fontSize: 12, color: C.green }}>{fmtHours(data.hours)}</span>
                <span style={{ fontSize: 12, color: C.muted }}>${(data.pay / 100).toFixed(2)}</span>
                {data.hours > 38 && <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: 'color-mix(in srgb, var(--team-bad, #ef4444) 15%, transparent)', color: C.red }}>⚠ {fmtHours(data.hours - 38)} OT</span>}
              </div>
              <div className="m-table-cards" style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                    {['Date','In','Out','Break','Hours','Pay','Status',''].map(h => (
                      <th key={h} style={{ padding: '8px 14px', textAlign: 'left', fontSize: 11, color: C.muted, fontWeight: 600 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.sheets.map(t => {
                    const dayStr = venueDay(t.clock_in, venueTz)
                    const hours = Number(t.hours_worked) || 0
                    const isActive = !t.clock_out
                    return (
                      <tr key={t.id} style={{ borderBottom: `1px solid ${C.border}`, background: t.is_overtime ? 'color-mix(in srgb, var(--team-bad, #ef4444) 4%, transparent)' : 'transparent' }}>
                        <td data-label="Date" style={{ padding: '10px 14px' }}>{dayStr}</td>
                        <td data-label="In" style={{ padding: '10px 14px' }}>{venueHm(t.clock_in, venueTz)}</td>
                        <td data-label="Out" style={{ padding: '10px 14px', color: isActive ? C.green : C.text }}>{isActive ? '● Active' : venueHm(t.clock_out, venueTz)}</td>
                        <td data-label="Break" style={{ padding: '10px 14px', color: C.muted }}>
                          <span>{t.break_minutes}m <span style={{ fontSize: 10, color: t.break_type === 'paid' ? C.green : C.muted }}>({t.break_type ?? 'unpaid'})</span></span>
                        </td>
                        <td data-label="Hours" style={{ padding: '10px 14px', fontWeight: 600, color: t.is_overtime ? C.red : C.text }}>{hours > 0 ? fmtHours(hours) : '—'}</td>
                        <td data-label="Pay" style={{ padding: '10px 14px', color: C.green }}>{isActive ? '—' : t.award_pay_cents != null ? `$${(t.award_pay_cents / 100).toFixed(2)}` : 'No pay rate'}</td>
                        <td data-label="Status" style={{ padding: '10px 14px' }}>
                          {t.approved ? (
                            <span style={{ fontSize: 11, color: C.green }}>✓ Approved</span>
                          ) : !t.clock_out ? (
                            <span style={{ fontSize: 11, color: 'var(--team-accent, #60a5fa)' }}>● Clocked in</span>
                          ) : (
<a href="#timesheet-check" style={{ fontSize: 14, color: C.amber, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>Waiting, see the check above</a>
                          )}
                        </td>
                        <td style={{ padding: '10px 14px' }}>
                          <button aria-label={`Delete ${name}'s timesheet for ${dayStr}`} onClick={() => deleteSheet(t.id)} style={{ fontSize: 13, color: C.muted, background: 'transparent', border: 'none', cursor: 'pointer' }}>✕</button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table></div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
