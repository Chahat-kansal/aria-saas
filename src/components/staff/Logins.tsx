'use client'
/** TEAM-5 — one list of who can get into what. The till and the stock app each had their own list of people that never mentioned the other. */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { Access, LoginRow } from '@/lib/staff/logins'
import { btn, C, card, para, row } from './hr-ui'

const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
const words = (a: Access[], last: boolean) => (a.length ? a.map(x => [x.on ? 'Yes' : 'Turned off', x.role ? x.role.replace(/_/g, ' ') : '', last ? (x.last ? `last in ${day(x.last)}` : 'never used') : '', x.by_name ? 'same name, not linked' : ''].filter(Boolean).join(', ')).join('; ') : 'No')
const APP = { on: 'Yes', invited: 'Invited, not in yet', off: 'No' } as const

export default function Logins() {
  const [d, setD] = useState<LoginRow[] | null | 'failed'>(null)
  useEffect(() => { fetch('/api/staff/logins').then(r => (r.ok ? r.json() : Promise.reject(new Error()))).then((j: { logins: LoginRow[] }) => setD(j.logins)).catch(() => setD('failed')) }, [])
  if (d === 'failed') return <p style={para}>This could not be loaded. Reload the page.</p>
  if (!d) return <div aria-busy="true" style={{ height: 180, borderRadius: 12, background: C.card }} />
  const staff = d.filter(x => x.staff_id), other = d.filter(x => !x.staff_id)
  const line = (x: LoginRow) => <section key={x.key} aria-label={x.name} style={{ ...card, padding: '12px 14px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}><b style={{ fontSize: 15.5, minWidth: 0, overflowWrap: 'anywhere' }}>{x.name}</b>{x.staff_id && <Link href={`/dashboard/staff/${x.staff_id}`} style={btn()}>Open</Link>}</div>
    <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '6px 14px', margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.45 }}>{([['Staff app', x.staff_app ? APP[x.staff_app] : 'Not on your team list'], ['Till', words(x.till, true)], ['Stock app', words(x.stock, false)]] as const).map(([k, v]) => <div key={k}><dt style={{ color: C.muted, fontSize: 14 }}>{k}</dt><dd style={{ margin: 0 }}>{v}</dd></div>)}</dl>
  </section>
  return <>
    <div style={{ ...row, marginTop: 0, marginBottom: 12 }}><Link href="/pos/settings/users" style={btn()}>Add or remove till logins</Link><Link href="/dashboard/staff/pos-users" style={btn()}>What each till login may do</Link><Link href="/dashboard/staff/inventory-team" style={btn()}>Stock app logins and PINs</Link></div>
    {staff.map(line)}{!staff.length && <p style={para}>Add a staff member first.</p>}
    {other.length > 0 && <><h2 style={{ fontSize: 16, fontWeight: 700, margin: '18px 0 4px' }}>Logins with nobody on your team list</h2><p style={{ ...para, marginBottom: 10 }}>Someone may have left, or the name is spelled another way. Check whether each one is still needed.</p>{other.map(line)}</>}
    <p style={para}>To give someone the staff app, open them and send the invite.</p>
  </>
}
