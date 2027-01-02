'use client'
/** MS-BOOK (M199) — the waitlist for staff: add somebody at the door, see who fits a free table, offer it, and mark them seated. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { btn, C, field } from '@/components/accounts/kit'
import type { Board, BoardRow } from '@/lib/bookings/waitlist'
import { MakeRoom, ROOM_URL, RoomPlanCard, type RoomList } from './MakeRoom'
import { clock, isLive, MINUTES, shortDay } from '@/lib/bookings/waitlist-rules'

const URL_ = '/api/bookings/waitlist', at = (iso: string) => new Date(iso).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })
const ENDED: Record<string, string> = { seated: 'Seated', lapsed: 'Did not answer in time', declined: 'Said no', left: 'Left' }
export function WaitlistBoard() {
  const { data, error, reload } = useRead<Board>(URL_, { what: 'the waitlist', every: 30_000 }), [name, setName] = useState(''), [phone, setPhone] = useState(''), [party, setParty] = useState('2'), [busy, setBusy] = useState(''), [said, setSaid] = useState('')
  // BEAT-THEM-1 — somebody no table fits may fit if others move. Asked only while the list is open.
  const room = useRead<RoomList>(ROOM_URL, { what: 'the tables', every: 60_000, quiet: true }), [open, setOpen] = useState('')
  async function makeRoom(r: BoardRow, key: string) {
    setBusy(r.id); setSaid(''); const x = await saveFetch(ROOM_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'waiter', id: r.id, key }) }); setBusy(''); void reload(); void room.reload()
    if (x.ok) { const d = await x.json().catch(() => ({})) as { texted?: boolean; table?: string }; setOpen(''); setSaid(d.texted ? `${d.table} is ready and ${r.name} has been texted.` : `${d.table} is ready. Call ${r.name}.`) }
  }
  async function send(body: Record<string, unknown>, key: string): Promise<Record<string, unknown> | null> {
    setBusy(key); setSaid(''); const r = await saveFetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); setBusy(''); void reload(); return r.ok ? r.json().catch(() => ({})) : null
  }
  if (!data) return <p style={{ color: error ? C.red : C.muted, fontSize: 15 }}>{error ?? 'Loading…'}</p>
  const live = data.rows.filter(isLive), door = live.filter(r => r.kind === 'door'), online = live.filter(r => r.kind === 'online'), ended = data.rows.filter(r => !isLive(r) || (r.kind === 'online' && r.state === 'accepted'))
  const offer = async (r: BoardRow) => { const d = await send({ action: 'offer', id: r.id }, r.id); if (d) setSaid(d.texted ? `${r.name} has been texted.` : `${r.name} has no text on the way. Call their name.`) }
  const line = (r: BoardRow) => { const fits = r.state === 'waiting' && !r.ready ? room.data?.people.find(p => p.id === r.id) : undefined; return (
    <li key={r.id} data-testid="waiter" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '12px 0', borderBottom: `1px solid ${C.line}` }}>
      <span style={{ minWidth: 0 }}><b style={{ fontSize: 16 }}>{r.place ? `${r.place}. ` : ''}{r.name}</b>, {r.party} {r.party === 1 ? 'person' : 'people'}{r.kind === 'online' ? `, ${shortDay(r.date)}${r.time ? ` ${clock(r.time)}` : ''}` : ''}
        <span style={{ display: 'block', fontSize: 14, color: r.ready || r.text_failed ? C.text : C.muted, marginTop: 3 }}>{r.state === 'offered' ? `${r.offer?.texted ? 'Texted' : 'Called'}, has until ${at(r.offer!.until)}` : r.state === 'accepted' ? 'Said yes, on the way' : r.text_failed ? `The text did not go. Call ${r.phone}` : r.ready ? `A table is free${r.table ? `: ${r.table}` : ''}` : `Joined ${at(r.joined_at)}${r.phone ? '' : ', no mobile'}`}</span></span>
      <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {r.state === 'waiting' && (r.ready || r.kind === 'door') && <button type="button" disabled={!!busy} style={btn(r.ready)} onClick={() => void offer(r)}>{busy === r.id ? 'One moment…' : r.phone ? 'Text them' : 'Called them'}</button>}
        {r.kind === 'door' && <button type="button" disabled={!!busy} style={btn(r.state === 'accepted')} onClick={() => void send({ action: 'seated', id: r.id }, r.id)}>Seated</button>}
        {r.state !== 'accepted' || r.kind === 'door' ? <button type="button" disabled={!!busy} style={btn()} onClick={() => void send({ action: 'left', id: r.id }, r.id)}>Gone</button> : null}
      </span>
      {fits && <div style={{ flexBasis: '100%' }}>{open === r.id ? <RoomPlanCard found={fits} name={r.name} busy={!!busy} label={r.phone && r.consent_at ? 'Move them and text ' + r.name : 'Move them'} onGo={() => void makeRoom(r, fits.plan.key)} /> : <button type="button" style={btn()} onClick={() => setOpen(r.id)}>They fit if {fits.plan.moves.length === 1 ? 'one booking moves' : `${fits.plan.moves.length} bookings move`}. Show me</button>}</div>}
    </li>
  ) }
  const list = { listStyle: 'none', margin: 0, padding: 0 } as const, h3 = { fontSize: 16, fontWeight: 700, margin: '22px 0 4px' } as const, row = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 15, minHeight: 44 } as const, pick = { ...row, flexWrap: 'nowrap' } as const
  return (
    <div style={{ maxWidth: 720 }}>
      <form onSubmit={async e => { e.preventDefault(); if (await send({ action: 'add', name, phone: phone || null, party: Number(party) }, 'add')) { setSaid(`${name} is on the list.`); setName(''); setPhone(''); setParty('2') } }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', background: C.card, padding: 14, borderRadius: 12 }}>
        <label style={{ fontSize: 14, flex: '1 1 150px' }}>Name<input value={name} onChange={e => setName(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 14, width: 80 }}>People<input inputMode="numeric" value={party} onChange={e => setParty(e.target.value.replace(/\D/g, '').slice(0, 2))} style={field} /></label>
        <label style={{ fontSize: 14, flex: '1 1 150px' }}>Mobile<input type="tel" value={phone} onChange={e => setPhone(e.target.value)} style={field} /></label>
        <button type="submit" disabled={!!busy || !name.trim() || !Number(party)} style={btn(true)}>Add</button>
        <p style={{ flexBasis: '100%', margin: 0, fontSize: 14, color: C.muted }}>Ask first: “Can we text you when your table is ready?” Leave the mobile empty if they say no.</p>
      </form>
      {said && <p role="status" style={{ fontSize: 15 }}>{said}</p>}{error && <p role="alert" style={{ fontSize: 15, color: C.red }}>{error}</p>}
      <h3 style={h3}>At the door</h3>{door.length ? <ul style={list}>{door.map(line)}</ul> : <p style={{ fontSize: 15, color: C.muted, margin: 0 }}>Nobody is waiting.</p>}
      {!data.knows_tables && door.length > 0 && <p style={{ fontSize: 14, color: C.muted }}>Aria cannot see which tables are free. Press “Text them” when it is.</p>}
      {(online.length > 0 || data.on) && <><h3 style={h3}>From the booking page</h3>{online.filter(r => r.state !== 'accepted').length ? <ul style={list}>{online.filter(r => r.state !== 'accepted').map(line)}</ul> : <p style={{ fontSize: 15, color: C.muted, margin: 0 }}>Nobody is waiting.</p>}</>}
      <MakeRoom recent={room.data?.recent ?? []} auto={room.data?.auto ?? false} onDone={() => { void reload(); void room.reload() }} />
      {ended.length > 0 && <details style={{ marginTop: 16 }}><summary style={{ fontSize: 15, minHeight: 44, cursor: 'pointer' }}>Finished ({ended.length})</summary><ul style={list}>{ended.map(r => <li key={r.id} style={{ fontSize: 15, padding: '8px 0' }}>{r.name}, {r.party}: {r.state === 'accepted' ? 'Said yes' : ENDED[r.state]}</li>)}</ul></details>}
      <h3 style={h3}>How it works</h3>
      <label style={pick}><input type="checkbox" checked={data.on} disabled={!!busy} onChange={e => void send({ action: 'settings', on: e.target.checked }, 'set')} style={{ width: 20, height: 20, flexShrink: 0 }} /> Guests can join on the booking page when a time is taken</label>
      {([['ask', 'Ask me first: I press before each text goes'], ['auto', 'Send by itself: the next group that fits is texted']] as const).map(([k, label]) => <label key={k} style={pick}><input type="radio" name="wait-mode" checked={data.mode === k} disabled={!!busy} onChange={() => void send({ action: 'settings', mode: k }, 'set')} style={{ width: 20, height: 20, flexShrink: 0 }} /> {label}</label>)}
      <label style={row}>They have <select value={data.minutes} disabled={!!busy} onChange={e => void send({ action: 'settings', minutes: Number(e.target.value) }, 'set')} style={{ ...field, width: 'auto' }}>{MINUTES.map(m => <option key={m} value={m}>{m} minutes</option>)}</select> to answer, then it goes to the next group.</label>
    </div>
  )
}
