'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-1 — what the team needs from the owner, worst first, each with its one tap. If nothing does, it is one line.
 * Every action here is the owner's own; nothing is sent to anyone. "Text" opens the phone's own messages with a draft.
 */
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import Link from 'next/link'
import { saveFetch } from '@/lib/api/save-fetch'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { usd as exact } from '@/components/payments/OrderMoney'
import { normaliseAuMobile, smsHref } from '@/lib/phone/device-actions'
import type { Attention } from '@/lib/staff/attention'
import type { Candidate, Gap } from '@/lib/staff/cover'
import { DOC_TYPES } from '@/lib/staff/doc-types'
import type { BidList } from '@/lib/staff/open-rules-store'

const C = { card: 'var(--bg-surface, #16211b)', up: 'var(--bg-elevated, #1f2c25)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,.1))', green: 'var(--team-accent, #9AD0B2)', deep: 'var(--team-accent, #2D5240)', red: 'var(--team-bad, #F6A5A0)', amber: 'var(--team-warn, #F2C078)' }
const btn = (main = false): CSSProperties => ({ minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap', background: main ? C.deep : 'transparent', color: main ? 'var(--team-on-accent, #fff)' : C.text, border: main ? '1px solid ' + C.deep : '1px solid var(--team-line, rgba(232,237,231,.24))', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' })
const field: CSSProperties = { width: '100%', minHeight: 46, borderRadius: 10, border: '1px solid var(--team-line, rgba(232,237,231,.2))', background: C.up, color: C.text, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box' }
const hm = (s: string) => s.slice(11, 16)
const day = (s: string) => new Date(s.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const span = (a: string, b: string) => `${day(a)} ${hm(a)}–${hm(b)}`
const yesterday = (today: string) => new Date(Date.parse(today + 'T12:00:00Z') - 86_400_000).toISOString().slice(0, 10)
const usd = (c: number) => '$' + (Math.abs(c) / 100).toFixed(0)
const change = (c: number) => (Math.abs(c) < 50 ? 'Costs the same' : c > 0 ? `Costs ${usd(c)} more` : `Saves ${usd(c)}`)

function Row({ tone, children, act, data }: { tone?: string; children: ReactNode; act?: ReactNode; /** Facts on the row for the bar checks. */ data?: Record<string, string | number> }) {
  return <li {...data} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '12px 0', borderTop: '1px solid ' + C.line }}><div style={{ flex: '1 1 210px', minWidth: 0, fontSize: 14.5, lineHeight: 1.45, color: tone ?? C.text }}>{children}</div>{act && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{act}</div>}</li>
}
const Small = ({ children }: { children: ReactNode }) => <span style={{ display: 'block', color: C.muted, fontSize: 13.5 }}>{children}</span>

export function NeedsYou({ venue, besideWhosIn = false }: { venue: string; /** "Who is in now" is on the same page: who is on and who is late are said there, once. */ besideWhosIn?: boolean }) {
  const [d, setD] = useState<Attention | null>(null), [failed, setFailed] = useState(false), [gap, setGap] = useState<string | null>(null), [adding, setAdding] = useState(false), [busy, setBusy] = useState(''), [said, setSaid] = useState(''), [all, setAll] = useState(false)
  const read = useReader(), bid = useBusiness()?.id
  const load = useCallback(async () => {
    try { setD(await read<Attention>('/api/staff/attention', { quiet: 'first' })); setFailed(false) } catch { setFailed(true) }
  }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  const [bids, setBids] = useState<string | null>(null), closeBids = useCallback(() => setBids(null), [])
  const closeGap = useCallback(() => setGap(null), []), closeAdd = useCallback(() => setAdding(false), [])
  const write = async (key: string, url: string, method: 'PATCH' | 'DELETE' | 'POST', body: unknown, ok: string) => {
    setBusy(key); setSaid('')
    const r = await saveFetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    if (r.ok) { const j = await r.clone().json().catch(() => ({})) as { published?: boolean | null }; setSaid(j.published === false ? ok + ' That week is still a draft, so staff see it when you publish.' : ok) }
    await load(); setBusy('')
  }
  const box: CSSProperties = { background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: '14px 16px', marginBottom: 16, color: C.text }
  if (failed && !d) return <section style={box}><p style={{ margin: 0, fontSize: 14.5 }}>Could not check what the team needs. <button type="button" onClick={() => void load()} style={btn()}>Try again</button></p></section>
  if (!d) return <section aria-busy="true" style={{ ...box, height: 64 }} />
  const l = d.labour
  const openRow = (o: Attention['open'][number]) => <Row key={o.id} act={<><button type="button" style={btn(true)} onClick={() => setGap(o.id)}>Fill it</button>{o.asked > 0 && <button type="button" style={btn(true)} onClick={() => setBids(o.id)}>See who asked</button>}<button type="button" disabled={!!busy} style={btn()} onClick={() => void write(o.id, `/api/staff/open-shifts?id=${o.id}`, 'DELETE', null, 'Open shift removed.')}>Remove</button></>}><b>Nobody on</b> {span(o.start, o.end)}{o.role ? `, ${o.role}` : ''}<Small>{o.asked ? `${o.asked} asked for it` : 'Offered in the app to everyone free'}</Small></Row>
  const superRow = (k: 'late' | 'soon') => { const x = d.super?.[k]; return x ? [<Row key={'su' + k} tone={k === 'late' ? C.red : undefined} data={{ 'data-testid': 'super-' + k, 'data-due': x.due }} act={<Link href="/dashboard/staff/payroll?tab=super" style={btn(k === 'late')}>Open</Link>}><b>{k === 'late' ? 'Super is past its date' : 'Super is due soon'}</b>: ${(x.cents / 100).toFixed(2)}{x.runs > 1 ? ` on ${x.runs} pay runs` : ''}<Small>{k === 'late' ? `The funds had to have it by ${day(x.due)}. If you have sent it, mark it there.` : `The funds must have it by ${day(x.due)}, so send it a few days before.`}</Small></Row>] : [] }
  // M277 — a paper that can close the shop comes before everything; the rest of the shop's papers go with the staff's.
  const paperRow = (x: NonNullable<Attention['shop_papers']>[number]) => <Row key={'sp' + x.id} tone={x.ended ? C.red : undefined} act={<Link href="/dashboard/compliance" style={btn(x.ended)}>Open</Link>}><b>{x.name}</b>: {x.words.charAt(0).toLowerCase() + x.words.slice(1)}{x.stops && <Small>{x.stops} {x.ended ? 'Renew it, then type the new end date.' : 'Start renewing it now.'}</Small>}</Row>
  const rows: ReactNode[] = [
    // MS-MONEY (M93d) — a customer's own money comes first. The button sends it; the line goes when it has gone.
    ...(d.refunds_owed ?? []).map(x => <Row key={'ro' + x.id} tone={C.red} act={<button type="button" disabled={!!busy} style={btn(true)} onClick={() => void write('ro' + x.id, '/api/payments/refunds', 'POST', { business_id: bid, kind: 'order', id: x.id }, 'The refund is on its way.')}>{busy === 'ro' + x.id ? 'Sending…' : `Refund ${exact(x.cents)}`}</button>}><b>Refund still owed:</b> {exact(x.cents)} for order {x.order_number}<Small>The order was called off after it was paid by card.</Small></Row>),
    ...(d.refunds_owed === null ? [<Row key="ro0"><b>Refunds owed to customers</b> could not be checked just now.</Row>] : []),
    // MS-BOOK — a guest's deposit, somebody waiting for a table that is free, and trade accounts past their date.
    ...(d.deposits_owed ?? []).map(x => <Row key={'dp' + x.id} tone={C.red} act={<button type="button" disabled={!!busy} style={btn(true)} onClick={() => void write('dp' + x.id, '/api/bookings/deposits', 'POST', { booking_id: x.id }, 'The deposit is on its way back.')}>{busy === 'dp' + x.id ? 'Sending…' : `Send back ${exact(x.cents)}`}</button>}><b>Deposit to send back:</b> {exact(x.cents)} to {x.name}<Small>The booking was cancelled, and the deposit is theirs.</Small></Row>),
    ...(d.deposits_owed === null ? [<Row key="dp0"><b>Booking deposits to send back</b> could not be checked just now.</Row>] : []),
    ...(d.waitlist ?? []).map(x => <Row key={'wl' + x.id} act={<><button type="button" disabled={!!busy} style={btn(true)} onClick={() => void write('wl' + x.id, '/api/bookings/waitlist', 'POST', { action: 'offer', id: x.id }, `${x.name} has been offered the table.`)}>{busy === 'wl' + x.id ? 'Offering…' : 'Offer it'}</button><Link href="/dashboard/bookings?tab=waitlist" style={btn()}>See the list</Link></>}><b>A table is free for {x.name}</b>, {x.party} {x.party === 1 ? 'person' : 'people'}<Small>{x.kind === 'door' ? 'Waiting at the door' : `Waiting for ${day(x.date)}${x.time ? ' ' + x.time : ''}`}</Small></Row>),
    ...(d.accounts_late === 'unread' ? [<Row key="ac0"><b>Customer accounts</b> could not be checked just now.</Row>] : d.accounts_late ? [<Row key="ac" act={<Link href="/dashboard/customer-tabs" style={btn(true)}>Look</Link>}><b>{exact(d.accounts_late.cents)} is overdue</b> on {d.accounts_late.accounts} customer {d.accounts_late.accounts === 1 ? 'account' : 'accounts'}<Small>{d.accounts_late.worst} is {d.accounts_late.late} {d.accounts_late.late === 1 ? 'day' : 'days'} late</Small></Row>] : []),
    ...(d.shop_papers ?? []).filter(x => x.stops).map(paperRow),
    ...(d.shop_papers === null ? [<Row key="sp0"><b>Licences and insurance</b> could not be checked just now.</Row>] : []),
    ...superRow('late'),
    ...(besideWhosIn ? [] : d.late_now).map((x, i) => <Row key={'l' + i} tone={C.red}><b>{x.name}</b> was due at {hm(x.start)} and has not clocked in ({x.minutes} min).</Row>),
    ...d.cant_work.map(x => <Row key={x.shift_id} act={<button type="button" style={btn(true)} onClick={() => setGap(x.shift_id)}>Find cover</button>}><b>{x.name} can&apos;t work</b> {span(x.start, x.end)}{x.reason ? <Small>“{x.reason}”</Small> : null}</Row>),
    // A shift people asked for comes before the single requests: only five rows show at first, and the choice between them must not hide.
    ...d.open.filter(o => o.asked > 0).map(openRow),
    ...d.requests.map(x => <Row key={x.id} act={<><button type="button" disabled={!!busy} style={btn(true)} onClick={() => void write(x.id, `/api/staff/swap/${x.id}`, 'PATCH', { status: 'approved' }, 'Approved. The roster is updated.')}>{busy === x.id ? 'Saving…' : 'Approve'}</button><button type="button" disabled={!!busy} style={btn()} onClick={() => void write('n' + x.id, `/api/staff/swap/${x.id}`, 'PATCH', { status: 'declined' }, 'Declined. The roster stays as it was.')}>Decline</button></>}>{x.words}<Small>{x.cost_known ? (x.words.includes('open shift') ? `Costs ${usd(x.cost_change_cents ?? 0)}` : change(x.cost_change_cents ?? 0)) : 'Cost unknown: a pay rate is missing'}{x.message ? `. “${x.message}”` : ''}</Small></Row>),
    ...d.open.filter(o => !o.asked).map(openRow),
    ...(d.built ?? []).map(x => <Row key={'b' + x.week + x.site} act={<Link href={`/dashboard/staff/roster?week=${x.week}${x.site && x.outlet ? `&site=${x.outlet}` : ''}`} style={btn(true)}>Check it</Link>}><b>Aria built the roster</b> for the week of {day(x.week)}{x.site ? `, ${x.site}` : ''}<Small>{x.held ? `It did not publish by itself. ${x.held}` : `${x.shifts} ${x.shifts === 1 ? 'shift' : 'shifts'}${x.gaps ? `, ${x.gaps} ${x.gaps === 1 ? 'gap' : 'gaps'}` : ', no gaps'}. Staff see it when you publish.`}</Small></Row>),
    ...superRow('soon'),
    ...(d.unmarked ? [(({ day: on, bookings }) => { const n = bookings.length, one = n === 1, send = (came: boolean) => void write('bk' + came, '/api/bookings/unmarked', 'POST', { day: on, ids: bookings.map(b => b.id), came }, came ? 'Marked as came.' : 'Marked as did not come.')
      return <Row key="bk" data={{ 'data-testid': 'bookings-unmarked', 'data-day': on }} act={<><button type="button" disabled={!!busy} style={btn(true)} onClick={() => send(true)}>{one ? 'Came' : 'They all came'}</button><button type="button" disabled={!!busy} style={btn()} onClick={() => send(false)}>{one ? 'Did not come' : 'None came'}</button>{!one && <Link href="/dashboard/bookings" style={btn()}>One by one</Link>}</>}><b>{n} {one ? 'booking' : 'bookings'} {on === yesterday(d.today) ? 'yesterday' : `on ${day(on)}`} {one ? 'was' : 'were'} not marked:</b> did they come?<Small>{bookings.slice(0, 4).map(b => `${b.name}${b.time ? ` ${b.time}` : ''}`).join(', ')}{n > 4 ? ` and ${n - 4} more` : ''}</Small></Row> })(d.unmarked)] : []),
    ...d.leave.map(x => <Row key={x.id} act={<><Link href="/dashboard/staff/leave" style={btn()}>Decide</Link>{x.shifts_affected > 0 && <Link href={`/dashboard/staff/away?who=${x.staff_id}&from=${x.from}&to=${x.to}`} style={btn()}>Plan cover</Link>}</>}><b>{x.name}</b> asked for {x.type.replace(/_/g, ' ')} leave, {day(x.from)}{x.to !== x.from ? ` to ${day(x.to)}` : ''}<Small>{x.shifts_affected ? `${x.shifts_affected} rostered shift${x.shifts_affected > 1 ? 's' : ''} would need cover` : 'No rostered shifts affected'}</Small></Row>),
    ...d.papers.map((x, i) => <Row key={'p' + i} tone={x.expired ? C.red : undefined} act={<Link href={`/dashboard/staff/${x.staff_id}`} style={btn()}>Open</Link>}><b>{x.name}</b>: {x.what} {x.words.charAt(0).toLowerCase() + x.words.slice(1)}{x.next_shift ? <Small>Next on {day(x.next_shift)} {hm(x.next_shift)}</Small> : null}</Row>),
    ...(d.shop_papers ?? []).filter(x => !x.stops).map(paperRow),
    ...(d.dates ?? []).map((x, i) => <Row key={'dt' + i} act={<Link href="/dashboard/staff/people" style={btn()}>Open</Link>}><b>{x.name}</b>: {x.words}<Small>{day(x.on)}{x.on < d.today ? ', already past' : ''}</Small></Row>),
    ...(d.not_confirmed.length ? [<Row key="nc" act={<Link href="/dashboard/staff/messages" style={btn()}>Message</Link>}><b>Not confirmed yet</b> for the next two days<Small>{d.not_confirmed.slice(0, 5).map(x => `${x.name} ${day(x.start)} ${hm(x.start)}`).join(', ')}{d.not_confirmed.length > 5 ? ` and ${d.not_confirmed.length - 5} more` : ''}</Small></Row>] : []),
    ...(d.rates_note ? [<Row key="rates"><b>Award rates</b><Small>{d.rates_note}</Small></Row>] : []),
    ...(d.sheets.look + d.sheets.clean ? [<Row key="ts" act={<Link href={`/dashboard/staff/timesheets?week=${d.sheets.weeks[0]}`} style={btn(true)}>Check</Link>}><b>Timesheets</b><Small>{[d.sheets.look ? `${d.sheets.look} need a look` : '', d.sheets.clean ? `${d.sheets.clean} clean, ready to approve in one tap` : ''].filter(Boolean).join(', ')}</Small></Row>] : []),
  ]
  const shown = all ? rows : rows.slice(0, 5)
  return (
    <section aria-label="What the team needs from you" style={box}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{rows.length ? 'Needs you' : 'Nothing about the team or your licences needs you'}</h2>
        <button type="button" style={btn()} onClick={() => setAdding(true)}>+ Open shift</button>
        {/* TEAM-2 — the wall tablet, clock checks, tablet PINs and notices waiting to go out. */}
        <Link href="/staff/team" style={{ ...btn(), display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Team chat</Link>
        <Link href="/staff/setup" style={{ ...btn(), display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Staff app set-up</Link>
      </div>
      {said && <p role="status" style={{ margin: '8px 0 0', fontSize: 14, color: C.green }}>{said}</p>}
      {rows.length > 0 && <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>{shown}</ul>}
      {rows.length > 5 && <button type="button" onClick={() => setAll(v => !v)} style={{ ...btn(), width: '100%', marginTop: 4 }}>{all ? 'Show fewer' : `Show ${rows.length - 5} more`}</button>}
      <p style={{ margin: '12px 0 0', paddingTop: 12, borderTop: '1px solid ' + C.line, fontSize: 14, lineHeight: 1.5, color: C.muted }}>
        {d.labour_today && (d.labour_today.wages_cents > 0 || d.labour_today.unknown_pay > 0 || d.labour_today.sales > 0) && <span style={{ display: 'block', marginBottom: 4 }}><b style={{ color: C.text }}>Today so far: {d.labour_today.wages_cents ? `$${(d.labour_today.wages_cents / 100).toFixed(0)}` : 'no'} wages</b>{d.labour_today.on_now ? `, counting ${d.labour_today.on_now} still on` : ''}, against ${d.labour_today.sales.toFixed(0)} of sales{d.labour_today.pct !== null ? <> (<b style={{ color: C.text }}>{d.labour_today.pct}%</b>)</> : null}.{d.labour_today.unknown_pay ? ` ${d.labour_today.unknown_pay} ${d.labour_today.unknown_pay > 1 ? 'shifts have' : 'shift has'} no pay rate and ${d.labour_today.unknown_pay > 1 ? 'are' : 'is'} not in that.` : ''}</span>}
        <b style={{ color: C.text }}>Wages this week: {l.hours ? `$${(l.worked_cents / 100).toFixed(0)}` : 'none yet'}</b>
        {l.hours ? ` for ${l.hours} h worked${l.topup_hours ? ` and ${l.topup_hours} h added to reach the award’s shortest shift` : ''}` : ''}{l.sales > 0 ? `, sales $${l.sales.toFixed(0)}` : ', no sales recorded'}{l.pct !== null ? <>. That is <b style={{ color: C.text }}>{l.pct}%</b> of sales.</> : l.unknown_pay ? `. ${l.unknown_pay} shift${l.unknown_pay > 1 ? 's have' : ' has'} no pay rate, so the share of sales is unknown.` : '.'}
        {d.on_now.length && !besideWhosIn ? ` On now: ${d.on_now.map(x => `${x.name} since ${x.since}`).join(', ')}.` : ''}{d.with_colleague ? ` ${d.with_colleague} swap${d.with_colleague > 1 ? 's' : ''} waiting on a colleague.` : ''}
      </p>
      {gap && <CoverSheet id={gap} venue={venue} onClose={closeGap} onChanged={load} />}
      {bids && <BidSheet id={bids} onClose={closeBids} onDone={msg => { setBids(null); setSaid(msg); void load() }} />}
      {adding && <OpenShiftSheet today={d.today} onClose={closeAdd} onDone={msg => { setAdding(false); setSaid(msg); void load() }} />}
    </section>
  )
}

export function OwnerSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="team-sheet" onClick={e => { if (e.target === e.currentTarget) onClose() }} style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: 'var(--team-card, #16211b)', color: C.text, width: '100%', maxWidth: 560, maxHeight: '88vh', overflowY: 'auto', borderRadius: '20px 20px 0 0', border: '1px solid ' + C.line, padding: '16px 16px calc(20px + env(safe-area-inset-bottom))' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}><h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>{title}</h2><button type="button" onClick={onClose} aria-label="Close" style={{ ...btn(), width: 44, padding: 0 }}>✕</button></div>
        {children}
      </div>
    </div>
  )
}

export function CoverSheet({ id, venue, onClose, onChanged }: { id: string; venue: string; onClose: () => void; onChanged: () => Promise<void> }) {
  const [d, setD] = useState<{ gap: Gap; people: Candidate[]; started?: boolean } | null | 'failed'>(null), [busy, setBusy] = useState(''), [done, setDone] = useState<{ p: Candidate | null; published: boolean } | null>(null)
  const read = useReader()
  useEffect(() => { read<{ gap: Gap; people: Candidate[]; started?: boolean }>(`/api/staff/cover?shift_id=${encodeURIComponent(id)}`, { quiet: true }).then(setD).catch(() => setD('failed')) }, [id, read])
  if (d === null) return <OwnerSheet title="Who is free" onClose={onClose}><p style={{ color: C.muted }}>Checking the roster, leave and availability…</p></OwnerSheet>
  if (d === 'failed') return <OwnerSheet title="Who is free" onClose={onClose}><p>That could not be checked. Close this and try again.</p></OwnerSheet>
  const g = d.gap, started = d.started === true, free = d.people.filter(p => !p.busy), rest = d.people.filter(p => p.busy)
  const act = async (key: string, body: Record<string, unknown>, p: Candidate | null) => {
    setBusy(key)
    const r = await saveFetch('/api/staff/cover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shift_id: id, ...body }) })
    setBusy('')
    if (r.ok) { const j = await r.clone().json().catch(() => ({})) as { published?: boolean }; setDone({ p, published: j.published !== false }); void onChanged() }
  }
  if (done) {
    const phone = normaliseAuMobile(done.p?.mobile), text = done.p ? `Hi ${done.p.first}, I've put you on ${span(g.start, g.end)}. Can you open the app and confirm? ${venue}` : ''
    return (
      <OwnerSheet title={done.p ? `${done.p.first} is on` : 'Offered to the team'} onClose={onClose}>
        <p style={{ fontSize: 15, lineHeight: 1.5 }}>{done.p ? `${done.p.name} has ${span(g.start, g.end)}. ${done.published ? 'It is in their app to confirm.' : 'That week is a draft, so they see it when you publish.'} Aria has not messaged them.` : 'Everyone who is free sees it in the app. You choose from the ones who ask.'}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{phone && <a href={smsHref(phone, text)} style={{ ...btn(true), flex: 1 }}>Text {done.p!.first}</a>}<button type="button" style={{ ...btn(!phone), flex: 1 }} onClick={onClose}>Done</button></div>
      </OwnerSheet>
    )
  }
  return (
    <OwnerSheet title={span(g.start, g.end)} onClose={onClose}>
      <p style={{ margin: '4px 0 0', fontSize: 14, color: C.muted, lineHeight: 1.45 }}>{[g.role, g.from ? `${g.from.name} was on${g.from.cost_cents ? ` (${usd(g.from.cost_cents)})` : ''}` : null].filter(Boolean).join('. ')}. Costs are for this exact shift at award rates.{started ? ' It has already started, so the app cannot offer it: ring someone.' : g.kind === 'open' ? ' Everyone free also sees it in the app and can ask for it.' : ''} Aria messages nobody.</p>
      <ul style={{ listStyle: 'none', margin: '12px 0 0', padding: 0 }}>
        {free.map(p => { const num = normaliseAuMobile(p.mobile); return (
          <Row key={p.id} data={{ 'data-testid': 'cover-person', 'data-staff-id': p.id, 'data-hours': p.hours_week, 'data-agreed': p.agreed ?? 'unknown', 'data-overtime': p.over_38 ? 'yes' : 'no', 'data-cost-cents': p.cost_cents ?? 'unknown' }} act={<>
            {num && <a data-testid="cover-call" href={'tel:' + num} style={btn()}>Call</a>}{num && <a href={smsHref(num, `Hi ${p.first}, can you work ${span(g.start, g.end)}? ${venue}`)} style={btn()}>Text</a>}
            <button type="button" disabled={!!busy} style={btn(true)} onClick={() => void act(p.id, { action: 'assign', staff_id: p.id }, p)}>{busy === p.id ? 'Saving…' : 'Put on'}</button></>}>
            <b>{p.name}</b> {p.cost_cents !== null ? usd(p.cost_cents) : 'cost unknown'}{p.cost_cents !== null && g.from?.cost_cents ? <span style={{ color: C.muted }}>, {change(p.cost_cents - g.from.cost_cents).toLowerCase()}</span> : null}
            <Small><span data-testid="cover-phone" style={{ color: C.text, fontVariantNumeric: 'tabular-nums' }}>{p.mobile || 'No phone number on file'}</span></Small>
            <Small>{[`${p.hours_week} h already this week${p.agreed != null ? ` of ${p.agreed} agreed` : ''}`, p.on_call ? 'on the last-minute list' : '', p.over_38 ? 'overtime: would go over 38' : 'no overtime', p.has_skill === false ? `no ${g.role} skill recorded` : '', p.cost_cents === null ? 'no pay rate on file' : ''].filter(Boolean).join(', ')}</Small>
          </Row>
        ) })}
      </ul>
      {!free.length && <p style={{ fontSize: 15 }}>Nobody is free then.</p>}
      {g.kind === 'shift' && !started && <button type="button" disabled={!!busy} style={{ ...btn(), width: '100%', marginTop: 8 }} onClick={() => void act('open', { action: 'open' }, null)}>{busy === 'open' ? 'Saving…' : 'Take it off the roster and offer it to everyone free'}</button>}
      {rest.length > 0 && <p style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.5, marginTop: 14 }}>Not free: {rest.map(p => `${p.name} (${p.busy})`).join(', ')}.</p>}
    </OwnerSheet>
  )
}

/** TEAM-2 — everyone who asked for one open shift, side by side: what each costs, and anything worth a look. */
function BidSheet({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: (said: string) => void }) {
  const [d, setD] = useState<BidList | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState('')
  const read = useReader()
  useEffect(() => { read<BidList>(`/api/staff/bids?id=${id}`, { what: 'who asked', quiet: true }).then(setD).catch(e => setErr((e as Error).message)) }, [id, read])
  const pick = async (b: BidList['bids'][number]) => { setBusy(b.request_id); const r = await saveFetch(`/api/staff/swap/${b.request_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'approved' }) }); setBusy(''); if (r.ok) onDone(`${b.name} has it. Everyone else who asked is told it has gone.`) }
  return (
    <OwnerSheet title={d ? span(d.shift.start, d.shift.end) : 'Who asked'} onClose={onClose}>
      {err && <p role="alert" style={{ fontSize: 14.5, color: C.red }}>{err}</p>}{!d && !err && <p style={{ fontSize: 14.5, color: C.muted }}>Loading…</p>}
      {d && <><p style={{ margin: '4px 0 0', fontSize: 14, color: C.muted, lineHeight: 1.45 }}>{[d.shift.role, d.rule.skill && `needs ${d.rule.skill}`, d.rule.cert && `needs ${DOC_TYPES[d.rule.cert as keyof typeof DOC_TYPES]}`].filter(Boolean).join(', ')}{d.shift.role || d.rule.skill || d.rule.cert ? '. ' : ''}Costs are for this exact shift at award rates.</p>
        <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>{d.bids.map(b => <Row key={b.request_id} act={<button type="button" disabled={!!busy || !!b.busy} style={{ ...btn(true), opacity: b.busy ? 0.5 : 1 }} onClick={() => void pick(b)}>{busy === b.request_id ? 'Saving…' : 'Give it to them'}</button>}><b>{b.name}</b> {b.cost_cents !== null ? usd(b.cost_cents) : 'cost unknown'}{b.cost_cents !== null && d.cheapest_cents !== null && b.cost_cents > d.cheapest_cents ? <span style={{ color: C.muted }}>, {usd(b.cost_cents - d.cheapest_cents)} more than the lowest</span> : null}{b.message && <Small>“{b.message}”</Small>}<Small>{[`${b.hours_week} h already this week`, b.on_call ? 'on the last-minute list' : ''].filter(Boolean).join(', ')}</Small>{(b.busy || b.cautions.length > 0) && <span style={{ display: 'block', fontSize: 13.5, color: C.amber }}>{b.busy ? `Not free: ${b.busy}` : `Look at: ${b.cautions.join('; ')}`}</span>}</Row>)}</ul>{!d.bids.length && <p style={{ fontSize: 15 }}>Nobody is waiting on this one now.</p>}</>}
    </OwnerSheet>
  )
}

export function OpenShiftSheet({ today, onClose, onDone }: { today: string; onClose: () => void; onDone: (said: string) => void }) {
  const [f, setF] = useState({ date: '', start: '09:00', end: '15:00', break_minutes: '30', role: '', people: '1' }), [need, setNeed] = useState({ skill_id: '', cert: '', auto: false, max: '' }), [skills, setSkills] = useState<Array<{ id: string; name: string }>>([]), [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF(v => ({ ...v, [k]: e.target.value }))
  const L = ({ t, children }: { t: string; children: ReactNode }) => <label style={{ display: 'block', fontSize: 14, color: C.muted }}><span style={{ display: 'block', margin: '0 0 5px' }}>{t}</span>{children}</label>
  const read = useReader()
  useEffect(() => { read<{ skills?: Array<{ id: string; name: string }> }>('/api/staff/bids', { what: 'the skills list' }).then(j => setSkills(j?.skills ?? [])).catch(() => undefined) }, [read])
  // TEAM-3 — with more than one site, say which one the shift is at.
  const [sites, setSites] = useState<Array<{ id: string; name: string }>>([]), [site, setSite] = useState('')
  useEffect(() => { read<{ sites?: Array<{ id: string; name: string }> }>('/api/staff/sites', { what: 'your sites' }).then(j => { const s = j?.sites ?? []; if (s.length > 1) { setSites(s); setSite(s[0].id) } }).catch(() => undefined) }, [read])
  const save = async () => {
    setBusy(true)
    const r = await saveFetch('/api/staff/open-shifts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...f, outlet_id: site || null, rule: { skill_id: need.skill_id || null, skill: skills.find(s => s.id === need.skill_id)?.name ?? null, cert: need.cert || null, auto: need.auto, max_cost_cents: need.auto && Number(need.max) > 0 ? Math.round(Number(need.max) * 100) : null } }) })
    setBusy(false)
    if (r.ok) onDone(need.auto ? 'Open shift added. The first person who fits gets it, and you will see it here.' : 'Open shift added. Everyone free who fits sees it in the app.')
  }
  return (
    <OwnerSheet title="Open shift" onClose={onClose}>
      <p style={{ margin: '4px 0 14px', fontSize: 14, color: C.muted, lineHeight: 1.45 }}>Staff who are free can ask for it.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 12 }}>
        <div style={{ gridColumn: '1 / -1' }}>{L({ t: 'Day', children: <input type="date" min={today} value={f.date} onChange={set('date')} style={field} /> })}</div>
        {sites.length > 1 && <div style={{ gridColumn: '1 / -1' }}>{L({ t: 'Site', children: <select value={site} onChange={e => setSite(e.target.value)} style={field}>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select> })}</div>}
        {L({ t: 'Start', children: <input type="time" value={f.start} onChange={set('start')} style={field} /> })}
        {L({ t: 'Finish', children: <input type="time" value={f.end} onChange={set('end')} style={field} /> })}
        {L({ t: 'Break (minutes)', children: <input inputMode="numeric" value={f.break_minutes} onChange={set('break_minutes')} style={field} /> })}
        {L({ t: 'How many people', children: <input inputMode="numeric" value={f.people} onChange={set('people')} style={field} /> })}
        <div style={{ gridColumn: '1 / -1' }}>{L({ t: 'Role (optional)', children: <input value={f.role} onChange={set('role')} maxLength={60} placeholder="Barista" style={field} /> })}</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 12, marginTop: 12 }}>
        {L({ t: 'Needs a skill', children: <select value={need.skill_id} onChange={e => setNeed({ ...need, skill_id: e.target.value })} style={field}><option value="">No</option>{skills.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select> })}
        {L({ t: 'Needs a certificate', children: <select value={need.cert} onChange={e => setNeed({ ...need, cert: e.target.value })} style={field}><option value="">No</option>{Object.entries(DOC_TYPES).filter(([k]) => k !== 'other').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select> })}
      </div>
      <div role="group" aria-label="Who picks" style={{ display: 'flex', gap: 8, marginTop: 12 }}>{([[false, 'I pick'], [true, 'First who fits gets it']] as const).map(([v, t]) => <button type="button" key={t} aria-pressed={need.auto === v} onClick={() => setNeed({ ...need, auto: v })} style={{ ...btn(need.auto === v), flex: 1, whiteSpace: 'normal' }}>{t}</button>)}</div>
      {need.auto && <div style={{ marginTop: 12 }}>{L({ t: 'Only if it costs no more than ($, optional)', children: <input inputMode="decimal" value={need.max} onChange={e => setNeed({ ...need, max: e.target.value.replace(/[^\d.]/g, '') })} style={field} /> })}<p style={{ margin: '8px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>It still comes to you if they would go over 38 hours, are under 18 or their age is not on file, have no pay rate, or their certificate has not been checked.</p></div>}
      <button type="button" disabled={!f.date || busy} onClick={() => void save()} style={{ ...btn(true), width: '100%', marginTop: 16, opacity: !f.date || busy ? 0.55 : 1 }}>{busy ? 'Saving…' : 'Offer it'}</button>
    </OwnerSheet>
  )
}
