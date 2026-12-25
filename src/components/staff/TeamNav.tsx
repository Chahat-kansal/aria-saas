'use client'
/**
 * TEAM-4 — one menu on every team page. The Staff page had 19 buttons in a row, two of them called Leave, and Pay was not
 * linked from it at all. Six everyday places, and everything else under More, each with what it is for.
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { RequestsButton } from './Requests'
import { MAIN, MORE } from '@/lib/staff/team-menu'

const B = '/dashboard/staff'
const at = (path: string, p: string) => (p === '' ? path === B || path === B + '/new' : path === B + p || path.startsWith(B + p + '/'))

export default function TeamNav() {
  const path = usePathname() ?? '', [open, setOpen] = useState(false)
  useEffect(() => { setOpen(false) }, [path])
  const more = MORE.flatMap(g => g[1]).find(x => at(path, x[0]))
  const tab = (on: boolean): React.CSSProperties => ({ minHeight: 44, padding: '0 14px', display: 'inline-flex', alignItems: 'center', borderRadius: 10, border: 'none', whiteSpace: 'nowrap', flexShrink: 0, fontSize: 15, fontWeight: on ? 700 : 500, fontFamily: 'inherit', textDecoration: 'none', cursor: 'pointer', background: on ? 'var(--team-accent-soft, rgba(127,184,151,0.16))' : 'transparent', color: on ? 'var(--text-primary, #E8EDE7)' : 'var(--text-secondary, #A8B5A8)' })
  return (
    <nav aria-label="Team" className="team-nav" style={{ borderBottom: '1px solid var(--divider, rgba(232,237,231,0.08))', padding: '8px 12px' }}>
      <style dangerouslySetInnerHTML={{ __html: '.team-nav-row{display:flex;gap:4px;flex-wrap:wrap}@media (max-width:640px){.team-nav-row{display:grid;grid-template-columns:repeat(5,auto)}.team-nav-row>*{justify-content:center;padding:0 4px!important;font-size:14px!important}}@media print{.team-nav{display:none}}' }} />
      <div className="team-nav-row">
        {MAIN.map(([p, label]) => <Link key={label} href={B + p} aria-current={at(path, p) ? 'page' : undefined} style={tab(at(path, p))}>{label}</Link>)}
        <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} style={{ ...tab(!!more || open), gridColumn: 'span 2' }}>{more ? more[1] : 'More'} <span aria-hidden style={{ marginLeft: 6, fontSize: 11 }}>{open ? '▲' : '▼'}</span></button>
        <RequestsButton style={tab(false)} />
      </div>
      {open && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,230px),1fr))', gap: '6px 20px', padding: '12px 6px 10px', maxWidth: 1100 }}>
        {MORE.map(([group, items]) => <div key={group}><p style={{ fontSize: 13.5, color: 'var(--text-secondary, #A8B5A8)', margin: '6px 0 2px' }}>{group}</p>
          {items.map(([p, label, what]) => <Link key={p} href={B + p} aria-current={at(path, p) ? 'page' : undefined} style={{ display: 'block', padding: '8px 0', textDecoration: 'none', color: 'var(--text-primary, #E8EDE7)' }}><span style={{ fontSize: 15, fontWeight: 600 }}>{label}</span><span style={{ display: 'block', fontSize: 13.5, color: 'var(--text-secondary, #A8B5A8)' }}>{what}</span></Link>)}</div>)}
      </div>}
    </nav>
  )
}
