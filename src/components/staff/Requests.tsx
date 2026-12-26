'use client'
/**
 * TEAM-7 — the one requests inbox, behind one button on every team page: leave, swaps and open shifts, each with what is needed to answer it, and
 * one tap for yes or no. The answers go through the routes that already decide them, and those change the roster.
 */
import { useCallback, useState, type CSSProperties } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import type { Inbox, InboxRow } from '@/lib/staff/requests-inbox'
import { btn, C, para } from './hr-ui'
import { OwnerSheet } from './NeedsYou'

const day = (s: string) => new Date(s + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const small: CSSProperties = { display: 'block', fontSize: 14, color: C.muted, lineHeight: 1.45 }
const usd = (c: number) => '$' + (Math.abs(c) / 100).toFixed(0)
const KIND = { leave: 'Leave', 'leave-cancel': 'Cancel leave', availability: 'Can’t work', swap: 'Swap', 'open-shift': 'Open shift' } as const

export function RequestsButton({ style }: { style: CSSProperties }) {
  const q = useRead<Inbox>('/api/staff/requests', { what: 'the requests waiting', quiet: true, every: 60_000 }), [open, setOpen] = useState(false), close = useCallback(() => setOpen(false), []), n = q.data?.count
  // Someone who may not answer requests is not shown the button at all.
  if (!q.data && q.error && !q.lost) return null
  return <>
    <button type="button" data-testid="requests-open" data-count={n ?? 'unknown'} aria-haspopup="dialog" aria-label={n === undefined ? 'Requests' : `Requests, ${n} waiting`} onClick={() => setOpen(true)} style={{ ...style, gridColumn: 'span 2' }}>Requests{n ? <span style={{ marginLeft: 6, minWidth: 20, padding: '1px 6px', boxSizing: 'border-box', borderRadius: 10, background: 'var(--team-accent, #F2C078)', color: 'var(--team-on-accent, #1C2620)', fontSize: 13, fontWeight: 700, textAlign: 'center' }}>{n}</span> : null}</button>
    {open && <RequestsInbox q={q.data ?? null} failed={!!q.error && !q.data} reload={q.reload} onClose={close} />}
  </>
}

function RequestsInbox({ q, failed, reload, onClose }: { q: Inbox | null; failed: boolean; reload: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(''), [said, setSaid] = useState(''), [no, setNo] = useState(''), [why, setWhy] = useState('')
  const answer = async (r: InboxRow, yes: boolean) => {
    setBusy(r.id); setSaid('')
    const url = r.kind === 'leave' || r.kind === 'leave-cancel' ? `/api/staff/leave/${r.id}` : r.kind === 'availability' ? `/api/staff/availability/${r.id}` : `/api/staff/swap/${r.id}`
    const a = await saveFetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r.kind === 'leave-cancel' ? (yes ? { status: 'cancelled' } : { keep: true }) : { status: yes ? 'approved' : 'declined', ...(r.kind === 'leave' && !yes && why.trim() ? { reason: why.trim() } : {}) }) })
    if (a.ok) {
      const j = await a.clone().json().catch(() => ({})) as { published?: boolean | null; roster?: { empty: number; changed: number; missed: string[] } | null; back?: { back: number; missed: string[] } | null }
      const hit = j.roster ? j.roster.empty + j.roster.changed : 0, draft = j.published === false ? ' That week is still a draft, so staff see it when you publish.' : ''
      setNo(''); setWhy('')
      if (r.kind === 'leave-cancel') setSaid(yes ? `Cancelled. ${j.back?.back ? `${r.name} is back on ${j.back.back === 1 ? 'the shift' : `${j.back.back} shifts`}. Check any cover you found.` : 'No shifts needed changing.'}${j.back?.missed.length ? ` Not changed: ${j.back.missed.join(' ')}` : ''}` : `Not cancelled. ${r.name} is told the leave still stands.`)
      else setSaid(!yes ? 'Declined. The roster stays as it was.' : r.kind === 'leave' ? `Approved. ${hit ? `${r.name} is off ${hit === 1 ? 'the shift' : `${hit} shifts`} in that time, so ${hit === 1 ? 'it needs' : 'they need'} cover.` : 'No shifts needed changing.'}${j.roster?.missed.length ? ` Not changed: ${j.roster.missed.join(' ')}` : ''}` : r.kind === 'availability' ? `Approved. The roster now shows ${r.name} can’t work then.${r.shifts ? ` ${r.shifts === 1 ? 'The shift' : `The ${r.shifts} shifts`} they already have then ${r.shifts === 1 ? 'is' : 'are'} still on it.` : ''}` : `Approved. The roster is updated.${draft}`)
    }
    await reload(); setBusy('')
  }
  return <OwnerSheet title={q?.count ? `Requests, ${q.count} waiting` : 'Requests'} onClose={onClose}><div data-testid="requests-inbox">
    {said && <p role="status" style={{ ...para, color: 'var(--team-accent, #9AD0B2)' }}>{said}</p>}
    {!q && <p style={para}>{failed ? 'The requests could not be read. Close this and try again.' : 'Reading the requests…'}</p>}
    {q && !q.rows.length && <p style={{ ...para, color: C.text }}>Nothing is waiting for you.</p>}
    <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>{q?.rows.map(r => <li key={r.id} data-testid="request-row" data-kind={r.kind} data-id={r.id} data-staff-id={r.staff_id} style={{ padding: '12px 0', borderTop: '1px solid ' + C.line }}>
      <span style={{ ...small, fontWeight: 600 }}>{KIND[r.kind]}</span>
      {r.kind === 'leave' ? <>
        <span style={{ fontSize: 15.5, lineHeight: 1.45 }}><b>{r.name}</b>, {r.type} leave, {day(r.from)}{r.to !== r.from ? ` to ${day(r.to)}` : ''}{r.part ? `, ${r.part.from} to ${r.part.to}` : ''}</span>
        {r.note && <span style={small}>“{r.note}”</span>}
        <span data-testid="request-balance" data-days={r.balance.days ?? 'unknown'} style={small}>{r.balance.words}</span>
        <span data-testid="request-others-off" data-count={r.others.length} style={{ ...small, ...(r.others.length ? { color: C.text } : {}) }}>{r.others.length ? `Also off then: ${r.others.join(', ')}` : 'Nobody else is off then'}</span>
        <span style={small}>{r.shifts ? `${r.shifts} rostered ${r.shifts === 1 ? 'shift' : 'shifts'} would need cover` : 'No rostered shifts in that time'}</span>
      </> : r.kind === 'leave-cancel' ? <>
        <span style={{ fontSize: 15.5, lineHeight: 1.45 }}><b>{r.name}</b> asks to cancel approved {r.type} leave, {day(r.from)}{r.to !== r.from ? ` to ${day(r.to)}` : ''}{r.part ? `, ${r.part.from} to ${r.part.to}` : ''}</span>
        {r.note && <span style={small}>“{r.note}”</span>}
        <span style={small}>A yes puts them back on the shifts the leave took them off.</span>
      </> : r.kind === 'availability' ? <>
        <span style={{ fontSize: 15.5, lineHeight: 1.45 }}><b>{r.name}</b> {r.words}</span>{r.note && <span style={small}>“{r.note}”</span>}
        <span style={small}>{r.shifts ? `Already rostered on ${r.shifts} ${r.shifts === 1 ? 'shift' : 'shifts'} then in the next four weeks. A yes does not take them off.` : 'No rostered shifts then in the next four weeks'}</span>
      </> : <>
        <span style={{ fontSize: 15.5, lineHeight: 1.45 }}>{r.words}</span>{r.message && <span style={small}>“{r.message}”</span>}
        <span style={small}>{r.passed ? 'This shift has already started, so it is too late to approve.' : r.cost_cents === null ? 'Cost unknown: a pay rate is missing' : r.kind === 'open-shift' ? `Costs ${usd(r.cost_cents)}` : Math.abs(r.cost_cents) < 50 ? 'Costs the same' : r.cost_cents > 0 ? `Costs ${usd(r.cost_cents)} more` : `Saves ${usd(r.cost_cents)}`}</span>
      </>}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        {!('passed' in r && r.passed) && <button type="button" data-testid="request-approve" disabled={!!busy} style={{ ...btn(true), flex: 1 }} onClick={() => void answer(r, true)}>{busy === r.id ? 'Saving…' : r.kind === 'leave' && r.texts ? 'Approve and text them' : r.kind === 'leave-cancel' ? 'Cancel the leave' : 'Approve'}</button>}
        <button type="button" data-testid="request-decline" disabled={!!busy} style={{ ...btn(), flex: 1 }} onClick={() => void answer(r, false)}>{r.kind === 'leave-cancel' ? 'Keep the leave' : 'Decline'}</button>
      </div>
      {r.kind === 'leave' && (no === r.id ? <label style={{ ...small, marginTop: 8 }}>Why, if you decline (they see this)<input value={why} onChange={e => setWhy(e.target.value)} maxLength={200} data-testid="request-reason" style={{ display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 44, marginTop: 4, padding: '0 12px', borderRadius: 10, border: '1px solid ' + C.line, background: 'var(--team-field, transparent)', color: C.text, fontSize: 16, fontFamily: 'inherit' }} /></label>
        : <button type="button" disabled={!!busy} onClick={() => { setNo(r.id); setWhy('') }} style={{ minHeight: 44, padding: 0, border: 'none', background: 'transparent', color: C.muted, fontSize: 14, textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit' }}>Add a reason before declining</button>)}
      </li>)}</ul>
    {!!q?.with_colleague && <p style={para}>{q.with_colleague} more {q.with_colleague === 1 ? 'is' : 'are'} waiting for a colleague to say yes first.</p>}
    {q?.rows.some(r => r.kind === 'leave') && <p style={para}>Declining leave does not text them. They see it, and your reason, in their app.</p>}
    {q?.availability_asks === false && <p style={para}>When staff change the days they can’t work, it saves straight away and shows on the roster. It is not a request, so it is not listed here.</p>}
  </div></OwnerSheet>
}
