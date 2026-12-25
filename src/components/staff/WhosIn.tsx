'use client'
/**
 * TEAM-7 — WHO IS IN NOW, all of the team on one screen, by area, worked out again every 30 seconds from the clock and the published roster.
 * Someone not turned up has Call, Text and Cover on their row. Text opens the phone's own messages with a draft; Aria sends nothing.
 */
import { useCallback, useState } from 'react'
import Link from 'next/link'
import { normaliseAuMobile, smsHref } from '@/lib/phone/device-actions'
import { useRead } from '@/lib/query/use-read'
import { byArea, clock12, draftFor, GROUPS, type Group, type InRow } from '@/lib/staff/whos-in'
import type { WhosIn as Data } from '@/lib/staff/whos-in-load'
import { btn, para } from './hr-ui'
import { CoverSheet, OwnerSheet } from './NeedsYou'
import { AbsentPane } from './ShiftTools'

const T = { text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,.12))' }
/** A mark and a colour for each state; the words beside it always say it too. */
const MARK: Record<Group, [string, string]> = { missing: ['!', 'var(--team-bad, #F6A5A0)'], late: ['●', 'var(--team-warn, #F2C078)'], in: ['●', 'var(--team-ok, #7FB897)'], break: ['‖', 'var(--text-primary, #E8EDE7)'], next: ['○', 'var(--text-secondary, #A8B5A8)'], never: ['!', 'var(--team-warn, #F2C078)'], done: ['✓', 'var(--text-secondary, #A8B5A8)'], off: ['–', 'var(--text-secondary, #A8B5A8)'] }
const CSS = `.wi{background:var(--bg-surface,#16211b);border:1px solid ${T.line};border-radius:14px;padding:10px 14px 12px;margin-bottom:16px;color:${T.text}}
.wi-areas{columns:4 230px;column-gap:20px}.wi-area{break-inside:avoid;margin:0 0 8px}.wi h3{font-size:13px;font-weight:700;margin:0;padding:3px 0;color:${T.muted};border-bottom:1px solid ${T.line}}
.wi ul{list-style:none;margin:0;padding:0}.wi li{break-inside:avoid}
.wi-r{display:flex;align-items:center;gap:6px;min-height:24px;font-size:13px;line-height:1.25}
.wi-p{flex:1;min-width:0;display:flex;align-items:baseline;gap:6px;background:none;border:none;padding:2px 0;min-height:0!important;color:inherit;font:inherit;text-align:left;cursor:pointer}
.wi-p:hover b,.wi-p:focus-visible b{text-decoration:underline}.wi-n{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}.wi-w{flex:0 0 auto;margin-left:auto;text-align:right;font-size:12.5px;white-space:nowrap}
.wi-a{display:flex;gap:6px;padding:0 0 4px 18px}.wi-a>*{flex:1;min-height:26px!important;border-radius:7px;border:1px solid var(--team-line,rgba(232,237,231,.28));background:none;color:${T.text};font:inherit;font-size:12.5px;font-weight:600;display:flex;align-items:center;justify-content:center;text-decoration:none;cursor:pointer}
.wi-add{flex-shrink:0;color:var(--team-accent,#9AD0B2);font-size:12.5px;font-weight:600;text-decoration:underline}.wi-off{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));column-gap:20px}
@media (max-width:819px){.wi-areas{columns:1}.wi-r{min-height:44px;font-size:15px}.wi-p{min-height:44px!important;align-items:center}.wi-w{font-size:14px}.wi-add{font-size:14px;min-height:44px;display:inline-flex;align-items:center;padding-left:6px}.wi-a{gap:8px;padding:0 0 8px}.wi-a>*{min-height:44px!important;font-size:14.5px;border-radius:10px}.wi-off{grid-template-columns:1fr}}`

export function WhosIn({ venue }: { venue: string }) {
  const q = useRead<Data>('/api/staff/whos-in', { what: 'who is in', quiet: true, every: 30_000 }), d = q.data
  const [pick, setPick] = useState<string | null>(null), [pane, setPane] = useState<'sick' | null>(null), [cover, setCover] = useState<string | null>(null), [said, setSaid] = useState('')
  const close = useCallback(() => { setPick(null); setPane(null) }, []), closeCover = useCallback(() => setCover(null), [])
  if (!d?.rows) return q.error || d ? (q.lost || !/not let you|only the owner/i.test(q.error ?? '') ? <section className="wi"><style>{CSS}</style><p style={{ margin: 0, fontSize: 14.5 }}>Who is in could not be read just now. <button type="button" style={btn()} onClick={() => void q.reload()}>Try again</button></p></section> : null) : <section aria-busy="true" className="wi" style={{ height: 300 }}><style>{CSS}</style></section>
  const owner = d.phones !== null, num = (id: string) => normaliseAuMobile(d.phones?.[id]), { areas, off } = byArea(d.rows, d.areas), r = d.rows.find(x => x.id === pick) ?? null, count = (g: Group) => d.rows.filter(x => x.group === g).length
  const hours = (x: InRow) => `/dashboard/staff/timesheets?week=${x.shift?.week_start.slice(0, 10) ?? ''}`, text = (x: InRow) => smsHref(num(x.id)!, draftFor(x, venue)), canCover = (x: InRow) => owner && !!x.shift?.roster && (x.group === 'missing' || x.group === 'next')
  const line = (x: InRow) => { const [mark, tint] = MARK[x.group], act = x.group === 'missing'
    return <li key={x.id} data-testid="whos-in-row" data-staff-id={x.id} data-state={x.state} data-late-minutes={x.late_minutes ?? undefined} data-area={x.area ?? undefined}>
      <div className="wi-r"><span aria-hidden style={{ width: 12, flexShrink: 0, textAlign: 'center', color: tint, fontWeight: 800 }}>{mark}</span>
        <button type="button" className="wi-p m-tap-ok" title={`${x.name}: ${x.words}`} onClick={() => setPick(x.id)}><b className="wi-n">{x.name}</b><span className="wi-w" style={{ color: x.group === 'missing' || x.group === 'late' || x.group === 'never' ? tint : T.muted, fontWeight: x.group === 'missing' ? 700 : 400 }}>{x.words}</span></button>{x.group === 'never' && <Link className="wi-add m-tap-ok" href={hours(x)} aria-label={`Add the hours ${x.name} worked`}>Add hours</Link>}</div>
      {act && owner && <div className="wi-a">{num(x.id) ? <><a className="m-tap-ok" href={'tel:' + num(x.id)} aria-label={`Call ${x.name}`}>Call</a><a className="m-tap-ok" href={text(x)} aria-label={`Text ${x.name}, a draft you send yourself`}>Text</a></> : <span style={{ border: 'none', color: T.muted }}>No phone number</span>}{canCover(x) && <button type="button" className="m-tap-ok" aria-label={`Find cover for ${x.name}`} onClick={() => setCover(x.shift!.id)}>Cover</button>}</div>}
    </li> }
  return <section className="wi" data-testid="whos-in" data-at={d.at} aria-label="Who is in now"><style>{CSS}</style>
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 14px', marginBottom: 6 }}>
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Who is in now</h2>
      <span style={{ fontSize: 13.5 }}>{GROUPS.filter(([g]) => count(g)).map(([g, w], i) => <span key={g} style={{ whiteSpace: 'nowrap' }}>{i ? ' · ' : ''}<span style={{ color: g === 'missing' || g === 'late' || g === 'never' ? MARK[g][1] : T.muted }}>{w} <b style={{ color: T.text }}>{count(g)}</b></span></span>)}</span>
      <span style={{ fontSize: 13, color: q.error ? 'var(--team-warn, #F2C078)' : T.muted, marginLeft: 'auto' }}>{q.error ? `Not updating. Last read ${d.at}` : `Updated ${d.at}`}</span>
    </div>
    {said && <p role="status" style={{ ...para, color: 'var(--team-accent, #9AD0B2)' }}>{said}</p>}
    {d.draft && <p style={{ ...para, color: 'var(--team-warn, #F2C078)' }}>Today&apos;s roster is still a draft. Staff can&apos;t see it, so nobody is counted as due or late.</p>}
    <div className="wi-areas">{areas.map(a => <div key={a.name} className="wi-area"><h3>{a.name}</h3><ul>{a.rows.map(line)}</ul></div>)}</div>
    {off.length > 0 && <><h3>Not on today, {off.length}</h3><ul className="wi-off">{off.map(line)}</ul></>}
    {d.unlinked.length > 0 && <p style={para}>Also clocked in, on no staff record: {d.unlinked.join(', ')}.</p>}

    {r && !cover && <OwnerSheet title={pane === 'sick' ? `${r.first} is not coming` : r.name} onClose={close}>
      {pane === 'sick' && r.shift ? <AbsentPane s={{ id: r.shift.id, staff_member_id: r.id, staff_name: r.name, start_time: r.shift.start, end_time: r.shift.end }} p={{ first: r.first }} owner={owner} tools={{ dirty: false, published: true, save: async () => true, reload: w => { setSaid(w); void q.reload() } }} onBack={() => setPane(null)} onDone={close} onOpen={id => { close(); setCover(id) }} />
        : <><p style={{ ...para, color: T.text }}>{r.words}.{r.shift ? ` Rostered ${clock12(r.shift.start)} to ${clock12(r.shift.end)}${r.area ? `, ${r.area}` : ''}.` : ''}</p>
          {owner && <p style={para}>{d.phones?.[r.id] ?? 'No phone number on file.'}</p>}
          <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
            {num(r.id) && <a style={btn(true)} href={'tel:' + num(r.id)}>Call {r.first}</a>}
            {num(r.id) && <a style={btn()} href={text(r)}>Text {r.first} (a draft you send)</a>}
            {r.group === 'never' && <Link style={btn(true)} href={hours(r)}>Add the hours they worked</Link>}
            {r.shift?.roster && (r.group === 'missing' || r.group === 'next') && <button type="button" style={btn()} onClick={() => setPane('sick')}>{r.first} is sick or not coming</button>}
            {canCover(r) && <button type="button" style={btn()} onClick={() => { const id = r.shift!.id; close(); setCover(id) }}>Find someone else for the shift</button>}
          </div></>}
    </OwnerSheet>}
    {cover && <CoverSheet id={cover} venue={venue} onClose={closeCover} onChanged={q.reload} />}
  </section>
}
