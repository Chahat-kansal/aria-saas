'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
/** TEAM-4 — everyone on the team: search, pay, skills, visa, staff app. Shown on People; it was a second list on the Staff page. */
import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { StaffMember } from '@/types/staff'
import { ownInk, tint } from '@/lib/staff/schedule-look'

const G = 'var(--team-accent, #7FB897)'
const inp: React.CSSProperties = { padding: '6px 10px', background: 'var(--team-up, rgba(255,255,255,0.05))', border: '1px solid var(--team-line, rgba(255,255,255,0.1))', borderRadius: 6, color: 'var(--text-primary, #e8ede7)', fontSize: 12, fontFamily: 'inherit' }


interface MR extends StaffMember {
  staff_member_skills?: Array<{ staff_skills: { name: string; color: string } | null }>
}

function PortalBadge({ member }: { member: MR }) {
  const [resending, setResending] = useState(false)
  const [msg, setMsg] = useState('')
  const resend = async () => {
    if (!member.business_id) return; setResending(true)
    const r = await saveFetch('/api/staff/invite/resend', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_member_id: member.id, business_id: member.business_id }) })
    const j = await r.json(); setMsg(r.ok ? `Resent to ${j.email}` : (j.error ?? 'Failed')); setResending(false)
  }
  if (member.portal_enabled || (member.user_id && member.invite_sent_at)) return <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'var(--team-accent-soft, rgba(16,185,129,0.2))', color: 'var(--team-ok, #10b981)' }}>Active</span>
  if (member.invite_sent_at) return (
    <div>
      <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'var(--team-warn-soft, rgba(245,158,11,0.2))', color: 'var(--team-warn, #f59e0b)' }}>Invited</span>
      <button onClick={resend} disabled={resending} style={{ display: 'block', fontSize: 10, color: G, background: 'none', border: 'none', cursor: 'pointer' }}>{resending ? '…' : 'Resend'}</button>
      {msg && <span style={{ fontSize: 10, color: msg.startsWith('Resent') ? G : 'var(--team-bad, #ef4444)' }}>{msg}</span>}
    </div>
  )
  return <span style={{ fontSize: 10, color: 'var(--team-quiet, rgba(255,255,255,0.5))' }}>Not invited</span>
}

export default function TeamList() {
  const [members, setMembers] = useState<MR[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('active')

  const read = useReader()
  const load = useCallback((q: string, s: string) => {
    const p = new URLSearchParams({ status: s }); if (q) p.set('q', q)
    read<{ members?: MR[] }>(`/api/staff/members?${p}`, { what: 'your team' }).then(d => setMembers(d.members ?? [])).catch(() => { /* said as a toast */ }).finally(() => setLoading(false))
  }, [read])
  useOnDataChanged(() => load(search, statusFilter))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setLoading(true); load(search, statusFilter) }, [statusFilter, load])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => load(search, statusFilter), 350); return () => clearTimeout(t) }, [search])

  const dn = (m: MR) => m.preferred_name ?? `${m.first_name} ${m.last_name}`
  const pay = (m: MR) => m.pay_rate_cents ? `$${(m.pay_rate_cents / 100).toFixed(2)}/hr` : '—'
  const SC: Record<string, [string, string]> = { active: ['var(--team-accent-soft, rgba(16,185,129,0.2))', 'var(--team-ok, #10b981)'], inactive: ['var(--team-warn-soft, rgba(245,158,11,0.2))', 'var(--team-warn, #f59e0b)'], terminated: ['var(--team-bad-soft, rgba(239,68,68,0.2))', 'var(--team-bad, #ef4444)'] }
  const visaDaysLeft = (m: MR) => {
    if (!m.visa_expiry_date) return null
    return Math.ceil((new Date(m.visa_expiry_date).getTime() - Date.now()) / 86400000)
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        <input type="text" placeholder="Search name or position…" value={search} onChange={e => setSearch(e.target.value)} style={{ ...inp, width: 220 }} />
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ ...inp, background: 'var(--team-field, #1a2420)' }}>
          {['active', 'inactive', 'terminated', 'all'].map(s => <option key={s} value={s} style={{ background: 'var(--team-field, #1a2420)' }}>{s[0].toUpperCase() + s.slice(1)}</option>)}
        </select>
        <Link href="/dashboard/staff/new" style={{ padding: '7px 14px', borderRadius: 8, background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #9AD0B2)', fontSize: 12, fontWeight: 600, textDecoration: 'none' }}>+ Add staff</Link>
      </div>
      {loading
        ? <p style={{ textAlign: 'center', padding: '32px 0', fontSize: 12, color: 'var(--team-quiet, rgba(255,255,255,0.5))' }}>Loading…</p>
        : members.length === 0
          ? <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--team-quiet, rgba(255,255,255,0.5))' }}><p>No staff found.</p><Link href="/dashboard/staff/new" style={{ color: G, fontSize: 12 }}>Add first member →</Link></div>
          : <div className="m-table-cards" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
              <thead><tr style={{ borderBottom: '1px solid var(--team-rule, rgba(255,255,255,0.06))' }}>
                {['Name', 'Position', 'Type', 'Pay', 'Skills', 'Visa', 'Portal', 'Status', ''].map((h, i) => <th key={i} style={{ padding: '6px 10px', textAlign: 'left', fontSize: 10, color: 'var(--team-quiet, rgba(255,255,255,0.55))', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</th>)}
              </tr></thead>
              <tbody>{members.map(m => (
                <tr key={m.id} style={{ borderBottom: '1px solid var(--team-rule, rgba(255,255,255,0.04))' }}>
                  <td style={{ padding: '8px 10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div data-own style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: m.color ?? 'var(--team-accent, #6366f1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: 'var(--team-on-accent, #fff)' }}>{m.first_name[0]}{m.last_name[0]}</div>
                      <div style={{ textAlign: 'left', minWidth: 0 }}><p style={{ fontWeight: 600, margin: 0 }}>{dn(m)}</p><p style={{ fontSize: 10, color: 'var(--team-quiet, rgba(255,255,255,0.55))', margin: 0 }}>{m.work_email ?? m.personal_email ?? ''}</p></div>
                    </div>
                  </td>
                  <td data-label="Position" style={{ padding: '8px 10px', color: 'var(--team-quiet, rgba(255,255,255,0.5))' }}>{m.position}</td>
                  <td data-label="Type" style={{ padding: '8px 10px', color: 'var(--team-quiet, rgba(255,255,255,0.5))', textTransform: 'capitalize' }}>{(m.employment_type ?? '').replace('_', ' ')}</td>
                  <td data-label="Pay" style={{ padding: '8px 10px', color: 'var(--team-quiet, rgba(255,255,255,0.5))' }}>{pay(m)}</td>
                  <td data-label={m.staff_member_skills?.length ? 'Skills' : undefined} style={{ padding: '8px 10px' }}><div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>{(m.staff_member_skills ?? []).slice(0, 2).map((s, j) => s.staff_skills && <span key={j} style={{ fontSize: 9, padding: '1px 5px', borderRadius: 3, background: tint(s.staff_skills.color ?? 'var(--team-accent, #6366f1)', 20), color: ownInk(s.staff_skills.color ?? 'var(--team-accent, #6366f1)') }}>{s.staff_skills.name}</span>)}</div></td>
                  <td data-label={m.visa_expiry_date ? 'Visa' : undefined} style={{ padding: '8px 10px' }}>{(() => { const d = visaDaysLeft(m); if (d === null) return null; const c = d < 30 ? 'var(--team-bad, #ef4444)' : d < 60 ? 'var(--team-warn, #f59e0b)' : 'var(--team-ok, #10b981)'; return <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: tint(c, 12.5), color: c }} title={'Visa expires ' + (m.visa_expiry_date ?? '')}>{d <= 0 ? 'Expired' : d + 'd'}</span> })()}</td>
                  <td data-label="Portal" style={{ padding: '8px 10px' }}><PortalBadge member={m} /></td>
                  <td data-label="Status" style={{ padding: '8px 10px' }}><span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: SC[m.status]?.[0] ?? 'var(--team-up, rgba(255,255,255,0.06))', color: SC[m.status]?.[1] ?? 'var(--team-quiet, rgba(255,255,255,0.5))', textTransform: 'capitalize' }}>{m.status}</span></td>
                  <td style={{ padding: '8px 10px' }}><Link href={`/dashboard/staff/${m.id}`} style={{ fontSize: 11, color: G }}>View →</Link></td>
                </tr>
              ))}</tbody>
            </table>
          </div>}
      <div style={{ marginTop: 16, padding: '12px 16px', background: 'var(--team-up, rgba(59,130,246,0.05))', border: '1px solid rgba(59,130,246,0.15)', borderRadius: 10 }}>
        <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--team-accent, #3B82F6)', marginBottom: 4 }}>Pay</p>
        <p style={{ fontSize: 11, color: 'var(--team-quiet, rgba(255,255,255,0.55))', marginBottom: 8 }}>Run pay here, or send the hours to your accounting software.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/dashboard/staff/payroll" style={{ padding: '10px 14px', borderRadius: 6, border: '1px solid rgba(59,130,246,0.3)', color: 'var(--team-accent, #3B82F6)', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>Open pay runs</Link>
          <Link href="/dashboard/xero" style={{ padding: '10px 14px', borderRadius: 6, border: '1px solid rgba(59,130,246,0.3)', color: 'var(--team-accent, #3B82F6)', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>Xero</Link>
        </div>
      </div>
    </div>
  )
}

