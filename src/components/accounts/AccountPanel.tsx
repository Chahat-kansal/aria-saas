'use client'
/** MS-BOOK (M103) — one customer's account: take a payment, see every line, change the limit, send a statement. Lines are only ever added; a mistake is put right with another line. */
import { useEffect, useRef, useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { money } from '@/lib/accounts/rules'
import type { Statement } from '@/lib/accounts/ledger'
import { btn, C, field, toCents, type AccountLine } from './kit'

type Post = (b: Record<string, unknown>, done: string) => Promise<boolean>
const KINDS = [['credit', 'Credit note'], ['charge', 'Charge without a sale'], ['adjustment', 'Correction']] as const
export function AccountPanel({ row, days, may, busy, post, onClose }: { row: AccountLine; days: number; may: boolean; busy: boolean; post: Post; onClose: () => void }) {
  const s = useRead<{ statement: Statement }>(`/api/pos/accounts?customer=${row.id}`, { what: 'this account' }), lines = s.data?.statement.lines ?? []
  const [paid, setPaid] = useState(''), [how, setHow] = useState<'cash' | 'card' | 'bank'>('card'), [limit, setLimit] = useState((row.limit_cents / 100).toFixed(2)), [own, setOwn] = useState(row.days === null ? '' : String(row.days))
  const [kind, setKind] = useState<'credit' | 'charge' | 'adjustment'>('credit'), [less, setLess] = useState(true), [amt, setAmt] = useState(''), [why, setWhy] = useState('')
  // One press is one line, however often it is sent: the id stays until it has been saved.
  const id = useRef(crypto.randomUUID()), once = async (b: Record<string, unknown>, done: string) => { const ok = await post({ ...b, id: id.current, customer_id: row.id }, done); if (ok) { id.current = crypto.randomUUID(); s.reload() } return ok }
  // On a phone the account opens under the whole list, so it is brought to the top of the screen.
  const box = useRef<HTMLElement>(null)
  useEffect(() => { if (window.matchMedia('(max-width: 900px)').matches) box.current?.scrollIntoView({ block: 'start' }) }, [])
  const p = toCents(paid), a = toCents(amt), lim = toCents(limit), day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }), h3 = { fontSize: 15, fontWeight: 700, margin: '20px 0 8px' } as const
  return (
    <section ref={box} aria-label={row.name} style={{ scrollMarginTop: 72, background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>{row.name}</h2><button type="button" onClick={onClose} style={btn()}>Close</button></div>
      <p style={{ fontSize: 15, margin: '6px 0 0' }}>{row.standing.owes > 0 ? `Owes ${money(row.standing.owes)}.` : row.standing.owes < 0 ? `${money(-row.standing.owes)} in credit.` : 'Owes nothing.'}{row.on ? ` Limit ${money(row.limit_cents)}.` : ' The account is off.'}</p>
      {row.standing.owes > 0 && <><h3 style={h3}>Payment received</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input aria-label="Amount received" inputMode="decimal" placeholder="0.00" value={paid} onChange={e => setPaid(e.target.value)} style={{ ...field, width: 120 }} /><button type="button" style={btn()} onClick={() => setPaid((row.standing.owes / 100).toFixed(2))}>All of it</button>
          <select aria-label="How they paid" value={how} onChange={e => setHow(e.target.value as typeof how)} style={{ ...field, width: 150 }}><option value="card">Card machine</option><option value="cash">Cash</option><option value="bank">Bank transfer</option></select>
          <button type="button" disabled={busy || !p || p <= 0} style={{ ...btn(true), opacity: busy || !p || p <= 0 ? 0.5 : 1 }} onClick={async () => { if (await once({ action: 'payment', cents: p, how }, `${money(p!)} received from ${row.name}.`)) setPaid('') }}>Save payment</button>
        </div><p style={{ fontSize: 14, color: C.muted, margin: '6px 0 0' }}>This is not a new sale. {how === 'cash' ? 'The cash goes in the drawer and is counted at close.' : 'The goods were counted as sales when they went out.'}</p></>}
      <h3 style={h3}>Every line</h3>
      {s.error ? <p role="alert" style={{ color: C.red, fontSize: 15 }}>{String(s.error)}</p> : !s.data ? <p style={{ color: C.muted }}>Loading…</p> : lines.length === 0 ? <p style={{ fontSize: 15, color: C.muted, margin: 0 }}>Nothing yet.</p> :
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 320, overflowY: 'auto' }}>{[...lines].reverse().map(l => <li key={l.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '8px 0', borderBottom: `1px solid ${C.line}`, fontSize: 15 }}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{l.what}<span style={{ display: 'block', fontSize: 13, color: C.muted }}>{day(l.at)}</span></span><span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{l.cents > 0 ? '+' : ''}{money(l.cents)}<span style={{ display: 'block', fontSize: 13, color: C.muted }}>owed {money(l.balance)}</span></span></li>)}</ul>}
      {may && <>
        <div style={{ marginTop: 14 }}>{row.email ? <button type="button" disabled={busy} style={btn()} onClick={() => void post({ action: 'statement', customer_ids: [row.id] }, '')}>Email a statement to {row.email}</button> : <p style={{ fontSize: 14, color: C.muted, margin: 0 }}>Add an email address to this customer to send statements.</p>}</div>
        <h3 style={h3}>Limit and days to pay</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <label style={{ fontSize: 14, display: 'grid', gap: 4 }}>Limit<input inputMode="decimal" value={limit} onChange={e => setLimit(e.target.value)} style={{ ...field, width: 120 }} /></label>
          <label style={{ fontSize: 14, display: 'grid', gap: 4 }}>Days<input inputMode="numeric" placeholder={String(days)} value={own} onChange={e => setOwn(e.target.value.replace(/\D/g, '').slice(0, 3))} style={{ ...field, width: 80 }} /></label>
          <button type="button" disabled={busy || lim === null || lim < 0} style={btn()} onClick={() => void post({ action: 'account', customer_id: row.id, on: true, limit_cents: lim, days: own === '' ? null : Math.min(120, Number(own)) }, 'Saved.')}>{row.on ? 'Save' : 'Turn on'}</button>
          {row.on && <button type="button" disabled={busy} style={btn()} onClick={() => void post({ action: 'account', customer_id: row.id, on: false, limit_cents: row.limit_cents, days: row.days }, 'The account is off. What they owe stays here.')}>Turn off</button>}
        </div>
        <h3 style={h3}>Write a line by hand</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select aria-label="What kind of line" value={kind} onChange={e => setKind(e.target.value as typeof kind)} style={{ ...field, width: 'auto', flex: '1 1 180px' }}>{KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
          {kind === 'adjustment' && <select aria-label="Which way" value={less ? 'less' : 'more'} onChange={e => setLess(e.target.value === 'less')} style={{ ...field, width: 'auto' }}><option value="less">They owe less</option><option value="more">They owe more</option></select>}
          <input aria-label="Amount" inputMode="decimal" placeholder="0.00" value={amt} onChange={e => setAmt(e.target.value)} style={{ ...field, width: 110 }} />
          <input aria-label="Why" placeholder="Why (stays on the account)" value={why} onChange={e => setWhy(e.target.value.slice(0, 250))} style={{ ...field, flex: '1 1 200px', width: 'auto' }} />
          <button type="button" disabled={busy || !a || a <= 0 || !why.trim()} style={{ ...btn(), opacity: !a || a <= 0 || !why.trim() ? 0.5 : 1 }} onClick={async () => { if (await once({ action: 'write', type: kind, cents: kind === 'adjustment' && less ? -a! : a, why }, 'The line is on the account.')) { setAmt(''); setWhy('') } }}>Add the line</button>
        </div>
      </>}
    </section>
  )
}
