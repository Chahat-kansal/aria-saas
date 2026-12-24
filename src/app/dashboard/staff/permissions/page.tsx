'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-3 — manager permissions. The owner picks a person and switches on only what they should be able to do. Everything is
 * off to begin with, one tap takes it back, and the list underneath shows every time a permission was used, by whom and when.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { saveFetch } from '@/lib/api/save-fetch'

interface Person { id: string; name: string; position: string | null; has_login: boolean; permissions: string[] }
interface Data { people: Person[]; log: Array<{ id: string; at: string; who: string; what: string }>; permissions: Array<{ id: string; label: string }> }
const C = { card: 'var(--bg-surface)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))' }
const HELP: Record<string, string> = {
  approve_timesheets: 'Approve and correct other people’s timesheets. Never their own.',
  approve_leave: 'Say yes or no to other people’s leave. Never their own.',
  edit_roster: 'Change shifts and publish the week.',
  see_pay_rates: 'See what people are paid and what shifts cost. Without this, wage figures are hidden from them.',
  run_pay: 'Start and approve a pay run. They still cannot change anyone’s rate, including their own.',
}
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export default function PermissionsPage() {
  const [d, setD] = useState<Data | null | 'failed'>(null), [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState('')
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>('/api/staff/permissions', { quiet: 'first' })) } catch { setD(p => (p && p !== 'failed' ? p : 'failed')) } }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  const flip = async (p: Person, id: string, on: boolean) => {
    setBusy(p.id + id)
    const r = await saveFetch('/api/staff/permissions', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_member_id: p.id, permission: id, on }) })
    setBusy('')
    if (r.ok) void load()
  }
  return (
    <div style={{ padding: '20px 16px', maxWidth: 720, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <Link href="/dashboard/staff" style={{ color: C.muted, fontSize: 14, display: 'inline-block', padding: '10px 0' }}>← Staff</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 6px' }}>What managers can do</h1>
      <p style={{ fontSize: 14.5, color: C.muted, lineHeight: 1.5, margin: '0 0 16px' }}>Only you can approve, roster and pay unless you switch it on for someone here. Everything starts off. Nobody can approve their own timesheet or leave, or change their own pay, whatever is switched on.</p>
      {d === 'failed' && <p style={{ fontSize: 14.5 }}>This could not be loaded. Reload the page.</p>}
      {!d && <div aria-busy="true" style={{ height: 160, borderRadius: 12, background: C.card }} />}
      {d && d !== 'failed' && <>
        {d.people.map(p => {
          const isOpen = open === p.id
          return (
            <div key={p.id} style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, marginBottom: 10 }}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : p.id)} style={{ width: '100%', minHeight: 56, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 14px', background: 'none', border: 'none', color: C.text, fontFamily: 'inherit', cursor: 'pointer', textAlign: 'left' }}>
                <span><b style={{ fontSize: 15.5 }}>{p.name}</b><span style={{ display: 'block', fontSize: 14, color: C.muted }}>{p.position || 'No job title'} · {p.permissions.length ? `${p.permissions.length} switched on` : 'nothing switched on'}</span></span>
                <span aria-hidden style={{ fontSize: 18, color: C.muted }}>{isOpen ? '−' : '+'}</span>
              </button>
              {isOpen && <div style={{ padding: '0 14px 12px' }}>
                {!p.has_login && <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, margin: '0 0 8px' }}>{p.name} has no staff login yet, so these do nothing until you invite them.</p>}
                {d.permissions.map(x => {
                  const on = p.permissions.includes(x.id)
                  return (
                    <label key={x.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '10px 0', borderTop: '1px solid ' + C.line, cursor: 'pointer', minHeight: 44 }}>
                      <input type="checkbox" role="switch" checked={on} disabled={busy === p.id + x.id} onChange={e => void flip(p, x.id, e.target.checked)} style={{ width: 24, height: 24, marginTop: 2, accentColor: '#2D5240', flexShrink: 0 }} />
                      <span><b style={{ fontSize: 15 }}>{x.label}</b><span style={{ display: 'block', fontSize: 14, color: C.muted, lineHeight: 1.45 }}>{HELP[x.id]}</span></span>
                    </label>
                  )
                })}
              </div>}
            </div>
          )
        })}
        {!d.people.length && <p style={{ fontSize: 14.5, color: C.muted }}>Add a staff member first.</p>}
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: '22px 0 6px' }}>What was done, and by whom</h2>
        {d.log.map(l => <div key={l.id} style={{ padding: '8px 0', borderBottom: '1px solid ' + C.line, fontSize: 14.5, lineHeight: 1.45 }}><b>{l.who}</b>: {l.what}<span style={{ display: 'block', color: C.muted, fontSize: 13.5 }}>{when(l.at)}</span></div>)}
        {!d.log.length && <p style={{ fontSize: 14.5, color: C.muted }}>Nothing yet. Each change you make here, and each time a manager uses a permission, is listed with the time.</p>}
      </>}
    </div>
  )
}
