'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { formatAuDate } from '@/lib/date-au'
import { saveFetch } from '@/lib/api/save-fetch'
import { useEffect, useState, useCallback } from 'react'
import { LeaveBalances } from '@/components/staff/LeaveBalances'
import { LeaveCalendar } from '@/components/staff/LeaveCalendar'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { leaveCounts, leaveShown } from '@/lib/staff/leave-counts'
import { daysWords } from '@/lib/staff/leave-count'
import { readLeaveNotes } from '@/lib/staff/leave-notes'
import { partOf } from '@/lib/staff/time-off'
import { venueToday } from '@/lib/staff/schedule-week'
import { tint } from '@/lib/staff/schedule-look'

const C = { bg: 'var(--bg-base)', card: 'var(--bg-surface)', elevated: 'var(--bg-elevated)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', green: 'var(--team-accent, #7FB897)', darkGreen: 'var(--team-accent, #2D5240)', border: 'var(--divider, rgba(232,237,231,0.08))', red: 'var(--team-bad, #ef4444)', amber: 'var(--team-warn, #f59e0b)' }
const INP: React.CSSProperties = { background: C.elevated, border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 12px', color: C.text, fontSize: 14, width: '100%', outline: 'none' }

interface LeaveRequest {
  /** They have a mobile on file, so approving texts them. */ texts?: boolean
  id: string; staff_id: string; staff_name?: string; leave_type: string
  start_date: string; end_date: string; days_taken: number; status: string
  notes: string | null; created_at: string; approved_at?: string | null
  staff_members?: { first_name: string; last_name: string }
}

const LEAVE_TYPES: Record<string, string> = { annual: 'Annual leave', sick: 'Sick leave', personal: 'Personal leave', parental: 'Parental leave', unpaid: 'Unpaid leave', other: 'Other' }

function statusColor(s: string) {
  if (s === 'approved') return { bg: 'var(--team-accent-soft, rgba(34,197,94,0.15))', color: 'var(--team-ok, #22c55e)' }
  if (s === 'declined') return { bg: 'var(--team-bad-soft, rgba(239,68,68,0.15))', color: 'var(--team-bad, #F87171)' }
  return { bg: 'var(--team-warn-soft, rgba(245,158,11,0.15))', color: 'var(--team-warn, #f59e0b)' }
}

export default function LeavePage() {
  const { business } = useBusinessContext()
  const venueTz = (business as unknown as { timezone?: string | null } | null)?.timezone ?? null
  const [leave, setLeave] = useState<LeaveRequest[]>([])
  const [staffList, setStaffList] = useState<Array<{ id: string; first_name: string; last_name: string; employment_type: string }>>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('pending')
  const [tab, setTab] = useState<'requests' | 'balances' | 'calendar'>('requests')
  const [actioning, setActioning] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ staff_id: '', leave_type: 'annual', start_date: '', end_date: '', notes: '' })
  const [bid, setBid] = useState('')
  // TEAM-3 — what to know before saying yes (clashes, blocked-out dates, rostered shifts, balance), per waiting request.
  const [warn, setWarn] = useState<Record<string, string[]>>({})

  const read = useReader()
  const load = useCallback(async () => {
    const [leaveData, membersData] = await Promise.all([
      read<{ leave?: LeaveRequest[] }>('/api/staff/leave?status=all', { what: 'leave requests' }).catch(() => null),
      read<{ members?: typeof staffList; business_id?: string }>('/api/staff/members?status=active', { what: 'your team' }).catch(() => null),
    ])
    // Not read is not "none": what was there stays, and the failure is said.
    if (leaveData) setLeave(leaveData.leave ?? [])
    if (membersData) setStaffList(membersData.members ?? [])
    if (membersData?.business_id) setBid(membersData.business_id)
    setLoading(false)
    try {
      const j = await read<{ leave?: Array<{ id: string; warnings?: string[] }> }>('/api/staff/leave/calendar', { what: 'leave clashes', quiet: true })
      setWarn(Object.fromEntries((j.leave ?? []).map(l => [l.id, l.warnings ?? []])))
    } catch { /* the requests still show; only the warnings are missing */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- staffList is only named for its type
  }, [read])

  useEffect(() => { void load() }, [load])
  useOnDataChanged(() => void load())

  const action = async (id: string, status: 'approved' | 'declined') => {
    const reason = status === 'declined' ? prompt('Why? They will see this. You can leave it empty.', '') : null
    if (status === 'declined' && reason === null) return
    setActioning(id)
    await saveFetch(`/api/staff/leave/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, ...(reason?.trim() ? { reason: reason.trim() } : {}) }) })
    setActioning(null)
    load()
  }
  /** They asked to cancel leave already approved. */
  const answerCancel = async (id: string, yes: boolean) => {
    setActioning(id)
    await saveFetch(`/api/staff/leave/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(yes ? { status: 'cancelled' } : { keep: true }) })
    setActioning(null)
    load()
  }

  const submit = async () => {
    if (!form.staff_id || !form.start_date || !form.end_date) return
    // TEAM-8 — the server counts the days they would have worked. This page used to send every calendar day.
    if (!(await saveFetch('/api/staff/leave', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, business_id: bid }) })).ok) return
    setForm({ staff_id: '', leave_type: 'annual', start_date: '', end_date: '', notes: '' })
    setShowForm(false)
    load()
  }

  // TEAM-7 — every request is read once; the filter only picks which of them the list shows, so the figures above it do not change with it.
  const shown = leaveShown(leave, filter)
  // FIX-ROUND-6 P2 — today, this month and every calendar cell are VENUE calendar dates. The cells
  // were `new Date(y, m, i + 1).toISOString()` — the UTC date of local midnight, so on an AU device
  // each cell looked up the PREVIOUS day's leave, and "today" was the UTC date until 10-11 am.
  const todayStr = venueToday(venueTz)
  const counts = leaveCounts(leave, todayStr)


  return (
    <div style={{ padding: 24, maxWidth: 900, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>Leave management</h1>
          <p style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>{counts.pending} pending · {counts.approvedThisMonth} approved this month</p>
        </div>
        <button onClick={() => setShowForm(v => !v)} style={{ background: C.darkGreen, color: 'var(--team-on-accent, #9AD0B2)', border: 'none', borderRadius: 8, padding: '8px 16px', fontWeight: 600, cursor: 'pointer', fontSize: 13 }}>
          + New request
        </button>
      </div>

      {/* Stats */}
      <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 10, marginBottom: 20 }}>
        {[
          { label: 'Pending', value: counts.pending, color: C.amber },
          { label: 'Approved this month', value: counts.approvedThisMonth, color: C.green },
          { label: 'Total days taken (year)', value: +counts.daysThisYear.toFixed(2), color: C.text },
          { label: 'Staff on leave today', value: counts.awayToday, color: 'var(--team-accent, #60a5fa)' },
        ].map(({ label, value, color }) => (
          <div key={label} style={{ background: C.card, borderRadius: 12, padding: '14px 16px' }}>
            <p style={{ fontSize: 22, fontWeight: 700, fontFamily: 'var(--font-fraunces, Fraunces), serif', fontStyle: 'italic', color }}>{value}</p>
            <p style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>{label}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 16 }}>
        {(['requests','balances','calendar'] as const).map(t => (
          <button key={t} onClick={() => { setTab(t); if (t === 'requests' && tab !== 'requests') void load() /* a date blocked, or a balance set, on another tab changes the warnings here */ }} style={{ padding: '7px 16px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: tab === t ? 600 : 400, background: tab === t ? C.darkGreen : 'transparent', color: tab === t ? 'var(--team-on-accent, #9AD0B2)' : C.muted }}>
            {t.charAt(0).toUpperCase()+t.slice(1)}
          </button>
        ))}
      </div>

      {/* New request form */}
      {showForm && (
        <div style={{ background: 'var(--team-accent-soft, rgba(45,82,64,0.1))', border: '1px solid var(--team-line, rgba(45,82,64,0.3))', borderRadius: 12, padding: 16, marginBottom: 16 }}>
          <p style={{ fontSize: 14, fontWeight: 600, color: C.green, marginBottom: 12 }}>New leave request</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, color: C.muted, display: 'block', marginBottom: 4 }}>Staff member</label>
              <select value={form.staff_id} onChange={e => setForm(p=>({...p,staff_id:e.target.value}))} style={INP}>
                <option value="" style={{background:'var(--team-field, #1a2420)'}}>Select staff…</option>
                {staffList.map(s => <option key={s.id} value={s.id} style={{background:'var(--team-field, #1a2420)'}}>{s.first_name} {s.last_name} ({s.employment_type})</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 12, color: C.muted, display: 'block', marginBottom: 4 }}>Leave type</label>
              <select value={form.leave_type} onChange={e => setForm(p=>({...p,leave_type:e.target.value}))} style={INP}>
                {Object.entries(LEAVE_TYPES).map(([k,v]) => <option key={k} value={k} style={{background:'var(--team-field, #1a2420)'}}>{v}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 12, color: C.muted, display: 'block', marginBottom: 4 }}>Start date</label>
              <input type="date" value={form.start_date} onChange={e => setForm(p=>({...p,start_date:e.target.value}))} style={INP} />
            </div>
            <div>
              <label style={{ fontSize: 12, color: C.muted, display: 'block', marginBottom: 4 }}>
                End date
              </label>
              <input type="date" value={form.end_date} onChange={e => setForm(p=>({...p,end_date:e.target.value}))} style={INP} />
            </div>
          </div>
          <div style={{ marginTop: 10 }}>
            <label style={{ fontSize: 12, color: C.muted, display: 'block', marginBottom: 4 }}>Notes (optional)</label>
            <input value={form.notes} onChange={e => setForm(p=>({...p,notes:e.target.value}))} placeholder="Reason for leave…" style={INP} />
            <p style={{ fontSize: 14, color: C.muted, margin: '6px 0 0', lineHeight: 1.45 }}>Only the days they would have worked come off their balance. Public holidays do not.</p>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button onClick={submit} disabled={!form.staff_id||!form.start_date||!form.end_date} style={{ background: C.darkGreen, color: 'var(--team-on-accent, #9AD0B2)', border: 'none', borderRadius: 8, padding: '9px 20px', fontWeight: 600, cursor: 'pointer', fontSize: 13, opacity: !form.staff_id ? 0.5 : 1 }}>Submit</button>
            <button onClick={() => setShowForm(false)} style={{ background: 'transparent', color: C.muted, border: `1px solid ${C.border}`, borderRadius: 8, padding: '9px 16px', cursor: 'pointer', fontSize: 13 }}>Cancel</button>
          </div>
        </div>
      )}

      {/* REQUESTS TAB */}
      {tab === 'requests' && (
        <>
          <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
            {['pending','approved','declined','all'].map(s => (
              <button key={s} onClick={() => setFilter(s)} style={{ padding: '5px 14px', borderRadius: 20, border: `1px solid ${filter===s?tint(C.green, 26.7):C.border}`, background: filter===s?'var(--team-accent-soft, rgba(127,184,151,0.1))':'transparent', color: filter===s?C.green:C.muted, fontSize: 12, cursor: 'pointer', fontWeight: filter===s?600:400, textTransform: 'capitalize' }}>{s}</button>
            ))}
          </div>
          {loading ? <p style={{ color: C.muted, fontSize: 14 }}>Loading…</p> : shown.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 0', color: C.muted }}>No {filter} leave requests.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {shown.map(req => {
                const sc = statusColor(req.status)
                const sm = req.staff_members
                const said = readLeaveNotes(req.notes), part = partOf(req)
                const name = req.staff_name ?? (sm ? `${sm.first_name} ${sm.last_name}` : 'Staff member')
                return (
                  <div key={req.id} style={{ background: C.card, borderRadius: 12, padding: '14px 18px', border: `1px solid ${C.border}`, borderLeft: `4px solid ${req.status==='approved'?C.green:req.status==='declined'?C.red:C.amber}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                          <span style={{ fontWeight: 700, fontSize: 15 }}>{name}</span>
                          <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: sc.bg, color: sc.color, fontWeight: 600 }}>{req.status}</span>
                        </div>
                        <p style={{ fontSize: 13, color: C.muted }}>{LEAVE_TYPES[req.leave_type] ?? req.leave_type} · {formatAuDate(req.start_date) || req.start_date} → {formatAuDate(req.end_date) || req.end_date} · <strong style={{ color: C.text }}>{daysWords(Number(req.days_taken) || 0)}</strong></p>
                        {said.note && <p style={{ fontSize: 14, color: C.muted, marginTop: 4, fontStyle: 'italic' }}>&ldquo;{said.note}&rdquo;</p>}
                        {part && <p style={{ fontSize: 14, color: C.muted, marginTop: 4 }}>Part of the day, {part.from} to {part.to}</p>}
                        {req.status === 'declined' && said.declined_because && <p style={{ fontSize: 14, color: C.muted, marginTop: 4 }}>You said: {said.declined_because}</p>}
                        {req.status === 'approved' && said.cancel_asked && <p style={{ fontSize: 14, color: C.amber, marginTop: 4 }}>They have asked to cancel this{said.cancel_asked.why ? `: “${said.cancel_asked.why}”` : ''}.</p>}
                        {req.status === 'pending' && (warn[req.id] ?? []).map(w => <p key={w} style={{ fontSize: 13.5, color: C.amber, marginTop: 4, lineHeight: 1.45 }}>• {w}</p>)}
                        {req.status === 'approved' && req.approved_at && <p style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>Approved {new Date(req.approved_at).toLocaleDateString('en-AU')}</p>}
                      </div>
                      {req.status === 'approved' && said.cancel_asked && (
                        <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                          <button onClick={() => void answerCancel(req.id, true)} disabled={actioning===req.id} style={{ minHeight: 44, fontSize: 14, padding: '0 14px', borderRadius: 8, background: C.darkGreen, color: 'var(--team-on-accent, #9AD0B2)', border: 'none', cursor: 'pointer', fontWeight: 600 }}>Cancel the leave</button>
                          <button onClick={() => void answerCancel(req.id, false)} disabled={actioning===req.id} style={{ minHeight: 44, fontSize: 14, padding: '0 14px', borderRadius: 8, background: 'transparent', color: C.text, border: `1px solid ${C.border}`, cursor: 'pointer' }}>Keep the leave</button>
                        </div>
                      )}
                      {req.status === 'pending' && (
                        <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                          <button onClick={() => action(req.id,'approved')} disabled={actioning===req.id} style={{ fontSize: 12, padding: '6px 14px', borderRadius: 8, background: C.darkGreen, color: 'var(--team-on-accent, #9AD0B2)', border: 'none', cursor: 'pointer', fontWeight: 600 }}>{req.texts ? 'Approve and text them' : 'Approve'}</button>
                          <button onClick={() => action(req.id,'declined')} disabled={actioning===req.id} style={{ fontSize: 12, padding: '6px 14px', borderRadius: 8, background: 'var(--team-bad-soft, rgba(239,68,68,0.1))', color: C.red, border: '1px solid rgba(239,68,68,0.3)', cursor: 'pointer' }}>Decline</button>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* BALANCES TAB */}
      {tab === 'balances' && <LeaveBalances businessId={bid || business?.id || ''} />}

      {/* CALENDAR TAB — TEAM-3: its own data (it used to show only what the Requests filter had loaded, so it was empty on
          "pending"), real weekdays, month by month, blocked-out dates and public holidays. */}
      {tab === 'calendar' && <LeaveCalendar today={todayStr} />}
    </div>
  )
}
