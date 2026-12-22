'use client'
/** TEAM-1 — leave balances the owner has set, less approved leave since. Nobody is given a made-up starting figure. */
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { formatAuDate } from '@/lib/date-au'

interface Row { staff_member_id: string; staff_name: string | null; leave_type: string; accrued_days: number; taken_days: number; remaining_days: number; as_at: string }
interface Data { balances: Row[]; not_set: Array<{ id: string; name: string }>; team: Array<{ id: string; name: string; casual: boolean }> }
const C = { card: 'var(--bg-surface)', up: 'var(--bg-elevated)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))' }
const field: React.CSSProperties = { width: '100%', minHeight: 46, borderRadius: 10, border: '1px solid rgba(232,237,231,.2)', background: C.up, color: C.text, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box' }

export function LeaveBalances({ businessId }: { businessId: string }) {
  const [d, setD] = useState<Data | null | 'failed'>(null), [f, setF] = useState({ staff_member_id: '', leave_type: 'annual', days: '' }), [busy, setBusy] = useState(false), [said, setSaid] = useState('')
  const load = useCallback(async () => { try { const r = await fetch(`/api/staff/leave/balances?business_id=${businessId}`); if (!r.ok) throw new Error(); setD(await r.json() as Data) } catch { setD('failed') } }, [businessId])
  useEffect(() => { if (businessId) void load() }, [businessId, load])
  if (d === 'failed') return <p style={{ color: C.text, fontSize: 14.5 }}>Leave balances could not be loaded. Reload the page.</p>
  if (!d) return <div aria-busy="true" style={{ height: 120, borderRadius: 12, background: C.card }} />
  const save = async () => {
    setBusy(true); setSaid('')
    const r = await saveFetch('/api/staff/leave/balances', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) })
    setBusy(false)
    if (r.ok) { setSaid('Saved.'); setF(v => ({ ...v, days: '' })); void load() }
  }
  return (
    <div style={{ color: C.text }}>
      <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, margin: '0 0 14px' }}>Type today&apos;s balance from the last payslip or your accountant. Aria takes approved leave off it from then on. It does not add leave earned since, so update it when you have a new figure.</p>
      <div style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
        <label style={{ fontSize: 14, color: C.muted }}>Person<select value={f.staff_member_id} onChange={e => setF(v => ({ ...v, staff_member_id: e.target.value }))} style={{ ...field, marginTop: 5 }}><option value="">Pick someone</option>{d.team.map(m => <option key={m.id} value={m.id}>{m.name}{m.casual ? ' (casual)' : ''}</option>)}</select></label>
        <label style={{ fontSize: 14, color: C.muted }}>Kind<select value={f.leave_type} onChange={e => setF(v => ({ ...v, leave_type: e.target.value }))} style={{ ...field, marginTop: 5 }}><option value="annual">Annual leave</option><option value="sick">Sick and carer’s leave</option></select></label>
        <label style={{ fontSize: 14, color: C.muted }}>Days today<input inputMode="decimal" value={f.days} onChange={e => setF(v => ({ ...v, days: e.target.value }))} placeholder="12.5" style={{ ...field, marginTop: 5 }} /></label>
        <button type="button" disabled={!f.staff_member_id || !f.days.trim() || busy} onClick={() => void save()} style={{ minHeight: 46, borderRadius: 10, border: 'none', background: '#2D5240', color: '#fff', fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', opacity: !f.staff_member_id || !f.days.trim() || busy ? 0.55 : 1 }}>{busy ? 'Saving…' : 'Set balance'}</button>
      </div>
      {said && <p role="status" style={{ fontSize: 14, color: '#9AD0B2' }}>{said}</p>}
      {d.balances.map(b => (
        <div key={b.staff_member_id + b.leave_type} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '12px 2px', borderBottom: '1px solid ' + C.line }}>
          <div style={{ minWidth: 0 }}><b style={{ fontSize: 15 }}>{b.staff_name ?? 'Former staff'}</b><span style={{ display: 'block', fontSize: 13.5, color: C.muted }}>{b.leave_type === 'annual' ? 'Annual leave' : 'Sick and carer’s leave'}. {b.accrued_days} set on {formatAuDate(b.as_at)}, {b.taken_days} approved since</span></div>
          <b style={{ fontSize: 17, whiteSpace: 'nowrap', color: b.remaining_days < 0 ? '#F6A5A0' : C.text }}>{b.remaining_days} days</b>
        </div>
      ))}
      {d.not_set.length > 0 && <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5 }}>No balance set: {d.not_set.map(m => m.name).join(', ')}.</p>}
      {!d.balances.length && !d.not_set.length && <p style={{ fontSize: 14, color: C.muted }}>Everyone on the team is casual, so nobody has a paid leave balance.</p>}
    </div>
  )
}
