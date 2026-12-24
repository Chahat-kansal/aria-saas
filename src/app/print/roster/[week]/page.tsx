'use client'
/**
 * TEAM-3 — the roster for the wall. One page, people down the side and the week across, no wage figures. Opens the print
 * dialog by itself. It prints what is saved, and says whether staff have been told (published) or not (draft).
 */
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'

interface Shift { id: string; staff_member_id: string; staff_name: string; start_time: string; end_time: string; role: string | null; break_minutes: number; break_at?: string | null }
const t = (iso: string) => { const h = Number(iso.slice(11, 13)), m = iso.slice(14, 16); return `${h % 12 || 12}${m === '00' ? '' : ':' + m}${h < 12 ? 'am' : 'pm'}` }
const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
const head = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function PrintRoster() {
  const week = String(useParams<{ week: string }>().week ?? '')
  const [d, setD] = useState<{ shifts: Shift[]; published: boolean; site: string | null } | null | 'failed'>(null)
  useEffect(() => {
    const site = new URLSearchParams(window.location.search).get('site')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) { setD('failed'); return }
    fetch(`/api/staff/roster?week_start=${week}&view=published${site ? `&outlet_id=${encodeURIComponent(site)}` : ''}`).then(async r => {
      if (!r.ok) throw new Error()
      const j = await r.json() as { shifts?: Shift[]; roster?: { published?: boolean; status?: string } | null; outlet_id?: string | null; sites?: Array<{ id: string; name: string }> }
      setD({ site: j.sites?.find(s => s.id === j.outlet_id)?.name ?? null, shifts: j.shifts ?? [], published: !!j.roster && (j.roster.published === true || j.roster.status === 'published') })
      setTimeout(() => window.print(), 400)
    }).catch(() => setD('failed'))
  }, [week])
  if (d === 'failed') return <p style={{ padding: 24, fontFamily: 'sans-serif' }}>This roster could not be loaded. Close this tab and try again from the roster page.</p>
  if (!d) return <p style={{ padding: 24, fontFamily: 'sans-serif' }}>Getting the roster ready…</p>
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const people = [...new Map(d.shifts.map(s => [s.staff_member_id, s.staff_name])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const cell: React.CSSProperties = { border: '1px solid #999', padding: '6px 5px', fontSize: 12, verticalAlign: 'top' }
  return (
    <div style={{ padding: 16, fontFamily: 'Arial, sans-serif', color: '#000', background: '#fff', minHeight: '100vh' }}>
      <style>{'@page { size: A4 landscape; margin: 10mm } @media print { .no-print { display: none } }'}</style>
      <h1 style={{ fontSize: 18, margin: '0 0 2px' }}>Roster{d.site ? `, ${d.site}` : ''}: week of {head(week)}</h1>
      <p style={{ fontSize: 12, margin: '0 0 10px' }}>{d.published ? 'Published.' : 'DRAFT: staff have not been told about this week yet.'} Printed {new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}. If a time here differs from your phone, your phone is right.</p>
      {!people.length ? <p>No shifts are saved for this week.</p> : (
        <table style={{ borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed' }}>
          <thead><tr><th style={{ ...cell, textAlign: 'left', width: '16%' }}>Name</th>{days.map(x => <th key={x} style={cell}>{head(x)}</th>)}</tr></thead>
          <tbody>{people.map(([id, name]) => (
            <tr key={id}><th scope="row" style={{ ...cell, textAlign: 'left' }}>{name}</th>
              {days.map(x => <td key={x} style={cell}>{d.shifts.filter(s => s.staff_member_id === id && s.start_time.slice(0, 10) === x).sort((a, b) => a.start_time.localeCompare(b.start_time)).map(s => <div key={s.id}><b>{t(s.start_time)} to {t(s.end_time)}</b>{s.role ? <><br />{s.role}</> : null}{s.break_minutes ? <><br />{s.break_minutes} min break{s.break_at ? ` at ${t('2000-01-01T' + s.break_at)}` : ''}</> : null}</div>)}</td>)}
            </tr>
          ))}</tbody>
        </table>
      )}
      <button type="button" className="no-print" onClick={() => window.print()} style={{ marginTop: 16, minHeight: 44, padding: '0 18px', fontSize: 15 }}>Print</button>
    </div>
  )
}
