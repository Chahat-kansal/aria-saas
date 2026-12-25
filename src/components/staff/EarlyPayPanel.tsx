'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-3 — early pay, the owner's side. Off until switched on. Each request shows what it does to this week's cash (the
 * till's own takings and the bills on record) before the owner says yes, the exact words the person agreed to, and what is
 * still to come off a pay. The owner pays from the business's own bank and ticks paid; Aria never moves money.
 */
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

interface Req { id: string; name: string; amount_cents: number; asked_at: string; status: string; earned_cents: number; signed_by: string; signed_at: string; authorisation_text: string; paid_at: string | null; taken_off_pay_cents: number; owing_cents: number; flags: string[]; can_settle: boolean; settled: { note: string } | null; cash: string | null; bank: { bsb: string | null; account: string | null } | null }
interface Settings { on: boolean; share_pct: number; max_request_cents: number | null; max_period_cents: number | null; blackout_days: number; auto_approve: boolean; pay_day_anchor: string | null; pay_every_days: number | null; tips_split: string | null }
interface Data { settings: Settings; requests: Req[]; out_cents: number; payout_connected: boolean }
const C = { card: 'var(--bg-surface)', up: 'var(--bg-elevated)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))', amber: 'var(--team-warn, #D9822B)' }
const field: React.CSSProperties = { width: '100%', minHeight: 46, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: C.up, color: C.text, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box', marginTop: 5 }
const btn = (main = false): React.CSSProperties => ({ minHeight: 44, padding: '0 14px', borderRadius: 10, border: main ? 'none' : '1px solid var(--team-line, rgba(127,127,127,.35))', background: main ? 'var(--team-accent, #2D5240)' : 'transparent', color: main ? 'var(--team-on-accent, #fff)' : C.text, fontSize: 14.5, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' })
const money = (c: number) => '$' + ((Number(c) || 0) / 100).toFixed(2)
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const WORDS: Record<string, string> = { waiting: 'waiting for you', approved: 'approved, not paid yet', declined: 'declined', paid: 'paid', cancelled: 'cancelled' }

export function EarlyPayPanel() {
  const [d, setD] = useState<Data | null | 'failed'>(null), [busy, setBusy] = useState(''), [open, setOpen] = useState(false), [words, setWords] = useState<string | null>(null)
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>('/api/staff/early-pay', { quiet: 'first' })) } catch { setD(p => (p && p !== 'failed' ? p : 'failed')) } }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  if (!d || d === 'failed') return d === 'failed' ? <p style={{ fontSize: 14.5, color: C.muted, marginTop: 16 }}>Early pay could not be loaded. Reload the page.</p> : null
  const s = d.settings
  const put = async (patch: Partial<Settings>) => { setBusy('set'); const r = await saveFetch('/api/staff/early-pay', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }); setBusy(''); if (r.ok) void load() }
  const act = async (id: string, body: Record<string, unknown>) => { setBusy(id); const r = await saveFetch(`/api/staff/early-pay/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); setBusy(''); if (r.ok) void load() }
  const dollars = (v: string) => (v.trim() === '' ? null : Math.round(Number(v) * 100) || null)
  const live = d.requests.filter(r => r.status === 'waiting' || r.status === 'approved' || r.owing_cents > 0), past = d.requests.filter(r => !live.includes(r)).slice(0, 12)
  return (
    <section aria-label="Early pay" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 16, marginTop: 20, color: C.text }}>
      <b style={{ fontSize: 16 }}>Early pay</b>
      <p style={{ fontSize: 14.5, color: C.muted, lineHeight: 1.5, margin: '4px 0 8px' }}>Lets staff ask for part of the wages they have already earned, before pay day. You pay it from your own bank and it comes off their next pay, with their written agreement. No fees, no interest, and Aria never holds the money.</p>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15, cursor: 'pointer' }}>
        <input type="checkbox" role="switch" checked={s.on} disabled={busy === 'set'} onChange={e => void put({ on: e.target.checked })} style={{ width: 24, height: 24, accentColor: 'var(--team-accent, #2D5240)', flexShrink: 0 }} />
        <span>Offer early pay at this venue</span>
      </label>
      {s.on && <>
        <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} style={{ ...btn(), marginTop: 6 }}>{open ? 'Hide the limits' : `Limits: up to ${s.share_pct}% of earned pay${s.auto_approve ? ', approved by your rule' : ', you approve each one'}`}</button>
        {open && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 10 }}>
          <label style={{ fontSize: 14, color: C.muted }}>Share of earned pay, %<input inputMode="numeric" defaultValue={s.share_pct} onBlur={e => { const n = Number(e.target.value); if (n >= 1 && n <= 100 && n !== s.share_pct) void put({ share_pct: n }) }} style={field} /></label>
          <label style={{ fontSize: 14, color: C.muted }}>Most per request, $<input inputMode="decimal" defaultValue={s.max_request_cents ? s.max_request_cents / 100 : ''} placeholder="no limit" onBlur={e => void put({ max_request_cents: dollars(e.target.value) })} style={field} /></label>
          <label style={{ fontSize: 14, color: C.muted }}>Most out at once, $<input inputMode="decimal" defaultValue={s.max_period_cents ? s.max_period_cents / 100 : ''} placeholder="no limit" onBlur={e => void put({ max_period_cents: dollars(e.target.value) })} style={field} /></label>
          <label style={{ fontSize: 14, color: C.muted }}>A pay day<input type="date" defaultValue={s.pay_day_anchor ?? ''} onBlur={e => void put({ pay_day_anchor: e.target.value || null })} style={field} /></label>
          <label style={{ fontSize: 14, color: C.muted }}>Pay day comes every<select value={s.pay_every_days ?? ''} onChange={e => void put({ pay_every_days: (Number(e.target.value) || null) as 7 | 14 | 28 | null })} style={field}><option value="">not set</option><option value="7">week</option><option value="14">fortnight</option><option value="28">four weeks</option></select></label>
          <label style={{ fontSize: 14, color: C.muted }}>Closed this many days before pay day<input inputMode="numeric" defaultValue={s.blackout_days} onBlur={e => { const n = Number(e.target.value); if (n >= 0 && n <= 14 && n !== s.blackout_days) void put({ blackout_days: n }) }} style={field} /></label>
          <label style={{ fontSize: 14, color: C.muted }}>Tips are shared<select value={s.tips_split ?? ''} onChange={e => void put({ tips_split: (e.target.value || null) as 'by_hours' | null })} style={field}><option value="">not set (staff see “unknown”)</option><option value="by_hours">by hours worked</option></select></label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14.5, cursor: 'pointer', gridColumn: '1 / -1' }}>
            <input type="checkbox" role="switch" checked={s.auto_approve} disabled={busy === 'set'} onChange={e => void put({ auto_approve: e.target.checked })} style={{ width: 22, height: 22, accentColor: 'var(--team-accent, #2D5240)', flexShrink: 0 }} /><span>Approve requests inside these limits without asking me</span>
          </label>
        </div>}
        <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, margin: '10px 0 0' }}>Nobody under 18 gets early pay unless you have recorded a parent’s or guardian’s written agreement on their profile, and nobody whose date of birth is not on file. {d.out_cents > 0 ? `${money(d.out_cents)} is out now and comes off the next pays.` : ''}</p>
        {live.map(r => (
          <div key={r.id} style={{ borderTop: '1px solid ' + C.line, marginTop: 12, paddingTop: 12, fontSize: 14.5, lineHeight: 1.5 }}>
            <b>{r.name}: {money(r.amount_cents)}</b> <span style={{ color: C.muted }}>· {r.owing_cents > 0 && r.status === 'paid' ? `${money(r.owing_cents)} still to come off a pay` : WORDS[r.status]} · asked {when(r.asked_at)}</span>
            <div style={{ color: C.muted }}>Earned so far when they asked: {money(r.earned_cents)} before tax. Agreed in writing by “{r.signed_by}” on {when(r.signed_at)}.</div>
            {r.cash && <p style={{ margin: '6px 0 0' }}>{r.cash}</p>}
            {r.flags.map(f => <p key={f} style={{ margin: '6px 0 0', color: C.amber }}>{f}</p>)}
            {r.can_settle && <Settle busy={busy === r.id} save={note => void act(r.id, { action: 'settled', note })} />}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {r.status === 'waiting' && <><button type="button" disabled={busy === r.id} style={btn(true)} onClick={() => void act(r.id, { action: 'approve' })}>Approve</button><button type="button" disabled={busy === r.id} style={btn()} onClick={() => void act(r.id, { action: 'decline' })}>Decline</button></>}
              {r.status === 'approved' && <><button type="button" disabled={busy === r.id} style={btn(true)} onClick={() => void act(r.id, { action: 'paid', how: 'own_bank' })}>I’ve paid it from my bank</button>{d.payout_connected && <button type="button" disabled={busy === r.id} style={btn()} onClick={() => void act(r.id, { action: 'paid', how: 'partner' })}>Pay it through the payout service</button>}<button type="button" disabled={busy === r.id} style={btn()} onClick={() => void act(r.id, { action: 'decline' })}>Cancel it</button></>}
              <button type="button" style={btn()} aria-expanded={words === r.id} onClick={() => setWords(words === r.id ? null : r.id)}>{words === r.id ? 'Hide their agreement' : 'What they agreed to'}</button>
            </div>
            {r.status === 'approved' && r.bank && <p style={{ margin: '6px 0 0', color: C.muted }}>{r.bank.bsb && r.bank.account ? `Pay to BSB ${r.bank.bsb}, account ${r.bank.account}.` : 'Their bank details are not on file.'} {d.payout_connected ? '' : 'No payout service is connected, so pay it yourself and tick paid.'}</p>}
            {words === r.id && <p style={{ margin: '8px 0 0', padding: 10, borderRadius: 10, background: C.up }}>{r.authorisation_text}</p>}
          </div>
        ))}
        {!live.length && <p style={{ fontSize: 14.5, color: C.muted, margin: '10px 0 0' }}>Nobody is waiting, and nothing is out.</p>}
        {past.length > 0 && <details style={{ marginTop: 10, fontSize: 14.5 }}><summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', color: C.muted }}>Earlier ones</summary>{past.map(r => <div key={r.id} style={{ padding: '4px 0' }}>{r.name}: {money(r.amount_cents)} · {WORDS[r.status]}{r.status === 'paid' ? `, ${money(r.taken_off_pay_cents)} taken off pay` : ''}{r.settled ? `, the rest sorted out: ${r.settled.note}` : ''} · {when(r.asked_at)}</div>)}</details>}
      </>}
    </section>
  )
}

/** Money that can no longer come off a pay: the owner says how it was sorted out, and it stops counting as out. */
function Settle({ busy, save }: { busy: boolean; save: (note: string) => void }) {
  const [note, setNote] = useState('')
  return <div style={{ marginTop: 6 }}><label style={{ fontSize: 14, color: C.muted }}>How was it sorted out?<input value={note} maxLength={200} placeholder="Paid back in cash, or let go" onChange={e => setNote(e.target.value)} style={field} /></label><button type="button" disabled={busy || note.trim().length < 3} style={{ ...btn(), marginTop: 8, opacity: note.trim().length < 3 ? 0.55 : 1 }} onClick={() => save(note)}>It is sorted out</button></div>
}
