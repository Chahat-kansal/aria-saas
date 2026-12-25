'use client'
/** POS-2 — tables and tabs: every unpaid bill, and everything that can be done to one. Built for a phone first. */
import { useMemo, useState } from 'react'
import { tablesOn, type Bill, type BillLineView, type OpenBills, type Target } from './useOpenBills'
import { billHtml, gstIn, printBill } from './bill-print'
import { newId } from '@/lib/pos/bill-cart'
import { optionTexts } from '@/lib/pos/kitchen-text'

export const btn: React.CSSProperties = { minHeight: 44, padding: '8px 14px', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }
export const main: React.CSSProperties = { ...btn, border: 'none', background: '#2D5240', color: '#fff', fontWeight: 700 }
const field: React.CSSProperties = { minHeight: 44, width: '100%', boxSizing: 'border-box', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'var(--bg-base)', color: 'var(--text-primary)', padding: '8px 12px', fontSize: 16, fontFamily: 'inherit' }
const dim: React.CSSProperties = { color: 'var(--text-secondary)', fontSize: 13 }
const h2: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', margin: '18px 0 8px' }
const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 12 }
const money = (n: number) => 'A$' + (Number(n) || 0).toFixed(2)
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })
const opened = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : new Date(iso).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) }
const cash5 = (n: number) => Math.round(n * 20) / 20

interface Props {
  bills: OpenBills; businessName: string; canVoid: boolean; cartCount: number
  /** Surcharge or other lines the till would add to this bill now, so the printed bill matches what is charged. */
  extras?: (lines: BillLineView[]) => Array<{ label: string; amount: number }>
  onChoose: (t: Target) => void
  onPay: (bill: Bill, how: 'all' | 'split', take?: Record<string, number>) => void
  onRepeat: (bill: Bill) => void
}

export default function OpenBillsSheet(p: Props) {
  const { bills: b } = p, s = b.sheet
  if (!s) return null
  const bill = s.view === 'bill' ? b.bills.find(x => x.id === s.id) ?? null : null
  return (
    <div role="dialog" aria-modal="true" aria-label="Tables and tabs" data-added="pos-2" onKeyDown={e => { if (e.key === 'Escape') b.setSheet(null); e.stopPropagation() }}
      style={{ position: 'fixed', inset: 0, zIndex: 900, background: 'rgba(0,0,0,0.55)', display: 'flex', justifyContent: 'center' }} onClick={() => b.setSheet(null)}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(720px, 100%)', height: '100dvh', background: 'var(--bg-elevated)', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', fontFamily: "'Inter',system-ui,sans-serif" }}>
        {s.view === 'tables' ? <Tables key={s.bill ?? s.table} b={b} bill={b.bills.find(x => x.id === s.bill) ?? null} table={s.table} /> : s.view === 'bill' ? (bill ? <One key={bill.id} {...p} bill={bill} /> : <Gone back={() => b.setSheet({ view: 'list' })} />) : <List {...p} choosing={s.view === 'choose'} />}
      </div>
    </div>
  )
}
function Head({ title, sub, back, close }: { title: string; sub?: string; back?: () => void; close?: () => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderBottom: '1px solid var(--border-subtle)', flexShrink: 0 }}>
      {back && <button type="button" style={btn} onClick={back}>Back</button>}
      <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 17, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>{sub && <div style={dim}>{sub}</div>}</div>
      {close && <button type="button" style={btn} onClick={close}>Close</button>}
    </div>
  )
}
function Gone({ back }: { back: () => void }) {
  return <><Head title="This bill is closed" back={back} /><p style={{ padding: 16, fontSize: 15 }}>It was paid, joined or closed.</p></>
}
function Late({ b }: { b: OpenBills }) {
  return <>{b.stale && <p role="status" style={{ margin: '10px 0 0', fontSize: 14, color: 'var(--text-primary)', ...card, padding: 10 }}>{b.stale}</p>}</>
}

function List({ bills: b, choosing, onChoose }: Props & { choosing: boolean }) {
  const [name, setName] = useState('')
  const taken = new Set(b.bills.flatMap(tablesOn))
  const free = b.tables.filter(t => !taken.has(t.id))
  const tabName = name.trim().slice(0, 60)
  const same = b.bills.find(x => !x.table_id && x.name?.toLowerCase() === tabName.toLowerCase())
  const pick = (x: Bill) => choosing ? onChoose({ bill_id: x.id, table_id: x.table_id, name: x.name, label: x.label }) : b.setSheet({ view: 'bill', id: x.id })
  return <>
    <Head title={choosing ? 'Where does this order go?' : 'Tables and tabs'} close={() => b.setSheet(null)} />
    <div style={{ flex: 1, overflowY: 'auto', padding: '0 12px 24px' }}>
      <Late b={b} />
      <h2 style={h2}>New tab</h2>
      <form style={{ display: 'flex', gap: 8 }} onSubmit={e => { e.preventDefault(); if (same) pick(same); else if (tabName) onChoose({ bill_id: null, table_id: null, name: tabName, label: tabName }) }}>
        <input style={field} value={name} onChange={e => setName(e.target.value)} placeholder="Name on the tab" aria-label="Name on the tab" maxLength={60} />
        <button type="submit" style={{ ...main, flexShrink: 0, opacity: tabName ? 1 : 0.5 }} disabled={!tabName}>{same ? 'Open it' : 'Start'}</button>
      </form>
      {same && <p style={{ ...dim, margin: '6px 0 0' }}>There is already a tab called {same.name}.</p>}

      <h2 style={h2}>{b.bills.length === 0 ? 'No unpaid bills' : `Unpaid: ${b.bills.length}, ${money(b.bills.reduce((t, x) => t + x.total - x.paid, 0))}`}</h2>
      <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))' }}>
        {b.bills.map(x => { const held = x.lines.filter(l => !l.sent_at && !l.pending).length, late = x.lines.some(l => l.pending); return (
          <button key={x.id} type="button" onClick={() => pick(x)} style={{ ...btn, ...card, textAlign: 'left', padding: 12, display: 'flex', gap: 10, alignItems: 'center' }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 16, fontWeight: 700, overflowWrap: 'anywhere' }}>{x.label}</span>
              <span style={{ ...dim, fontWeight: 400 }}>{opened(x.opened_at)} · {x.lines.reduce((n, l) => n + l.quantity, 0)} items{held ? ` · ${held} on hold` : ''}{late ? ' · not sent yet' : ''}</span>
            </span>
            <span style={{ textAlign: 'right' }}><span style={{ display: 'block', fontSize: 16, fontWeight: 700 }}>{money(x.total - x.paid)}</span>{x.paid > 0 && <span style={{ ...dim, fontWeight: 400 }}>{money(x.paid)} paid</span>}</span>
          </button>) })}
      </div>

      {b.tables.length > 0 && <>
        <h2 style={h2}>Free tables</h2>
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' }}>
          {free.map(t => (
            <button key={t.id} type="button" style={{ ...btn, ...card, padding: 8 }} onClick={() => onChoose({ bill_id: null, table_id: t.id, name: null, label: t.label })}>
              <span style={{ display: 'block', overflowWrap: 'anywhere' }}>{t.label}</span>
              <span style={{ ...dim, fontSize: 12, fontWeight: 400 }}>{t.status === 'available' ? `${t.seats} seats` : t.status === 'occupied' ? 'Seated, paid' : t.status === 'cleaning' ? 'To clean' : 'Reserved'}</span>
            </button>))}
        </div>
        {free.length === 0 && <p style={dim}>Every table has a bill.</p>}
      </>}
      {b.tables.length === 0 && <p style={{ ...dim, marginTop: 18 }}>No tables are set up. Use named tabs, or <a href="/pos/tables" style={{ color: 'inherit', textDecoration: 'underline' }}>add your tables</a>.</p>}
    </div>
  </>
}

/** A party over several tables: which ones are on this bill. Without a bill yet, they go with the order when it is sent. */
function Tables({ b, bill, table }: { b: OpenBills; bill: Bill | null; table: string }) {
  const [on, setOn] = useState<string[]>(() => bill ? tablesOn(bill) : [table, ...b.moreFor(table)])
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null)
  const other = (id: string) => { const x = b.billForTable(id); return x && x.id !== bill?.id ? x : null }
  const back = () => b.setSheet(bill ? { view: 'bill', id: bill.id } : null)
  const save = async () => {
    if (!bill) { b.setMore({ to: table, ids: on.filter(x => x !== table) }); b.setSheet(null); return }
    setBusy(true); setSaid(null)
    const { error } = await b.act({ op: 'tables', bill_id: bill.id, table_ids: on })
    setBusy(false); if (error) setSaid(error); else back()
  }
  return <>
    <Head title="Which tables are they at?" sub={bill?.label} back={bill ? back : undefined} close={() => b.setSheet(null)} />
    <div style={{ flex: 1, overflowY: 'auto', padding: '12px 12px 24px' }}>
      <Late b={b} />
      {said && <p role="alert" style={{ margin: '0 0 10px', padding: 10, borderRadius: 10, background: '#5B1F1A', color: '#fff', fontSize: 14 }}>{said}</p>}
      <p style={{ fontSize: 15, margin: '0 0 12px' }}>Tap every table this party is using. They share one bill and are free again together when it is paid.</p>
      <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))' }}>
        {[...b.tables].sort((x, y) => x.label.localeCompare(y.label, 'en', { numeric: true })).map(t => { const mine = on.includes(t.id), taken = other(t.id), first = !bill && t.id === table; return (
          <button key={t.id} type="button" aria-pressed={mine} disabled={busy || !!taken || first} style={{ ...(mine ? main : { ...btn, ...card }), minHeight: 60, padding: 8, opacity: taken ? 0.5 : 1 }} onClick={() => setOn(l => mine ? l.filter(x => x !== t.id) : [...l, t.id])}>
            <span style={{ display: 'block', overflowWrap: 'anywhere' }}>{t.label}</span>
            <span style={{ fontSize: 12, fontWeight: 400, color: mine ? 'inherit' : 'var(--text-secondary)' }}>{mine ? 'On this bill' : taken ? 'Has its own bill' : t.status === 'available' ? `${t.seats} seats` : t.status === 'occupied' ? 'Seated, paid' : t.status === 'cleaning' ? 'To clean' : 'Reserved'}</span>
          </button>) })}
      </div>
    </div>
    <div style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid var(--border-subtle)', flexShrink: 0 }}>
      <button type="button" style={{ ...main, flex: 1, opacity: on.length && !busy ? 1 : 0.5 }} disabled={busy || on.length === 0} onClick={() => void save()}>{busy ? 'Saving…' : on.length > 1 ? `Use these ${on.length} tables` : 'Use this table'}</button>
    </div>
  </>
}

type Mode = null | 'pay' | 'part' | 'money' | 'move' | 'join' | 'name' | 'close' | 'bill'
function One({ bills: b, bill, businessName, canVoid, cartCount, extras, onChoose, onPay, onRepeat }: Props & { bill: Bill }) {
  const [mode, setMode] = useState<Mode>(null)
  const [take, setTake] = useState<Record<string, number>>({})
  const [off, setOff] = useState<{ line: BillLineView; reason: string } | null>(null)
  const [text, setText] = useState(''), [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null)
  const more = useMemo(() => extras?.(bill.lines) ?? [], [extras, bill])
  const due = bill.total + more.reduce((s, x) => s + x.amount, 0) - bill.paid
  const held = bill.lines.filter(l => !l.sent_at && !l.pending)
  const courses = [...new Set(held.map(l => l.course).filter((c): c is number => !!c))].sort((x, y) => x - y)
  const groups = [...new Set(bill.lines.map(l => l.course ?? 0))].sort((x, y) => x - y)
  const taken = bill.lines.reduce((s, l) => s + (take[l.id] ?? 0), 0), takenWorth = bill.lines.reduce((s, l) => s + (l.line_total * (take[l.id] ?? 0)) / l.quantity, 0)
  const takenDue = takenWorth + (extras?.(bill.lines.filter(l => take[l.id] > 0).map(l => ({ ...l, line_total: (l.line_total * take[l.id]) / l.quantity }))) ?? []).reduce((s, x) => s + x.amount, 0)
  const choosing = mode === 'pay' || mode === 'part'
  const enter = (m: Mode) => { setMode(m); setTake({}); setText(''); setAmount(''); setSaid(null); setOff(null) }
  const run = async (body: Record<string, unknown>, then?: (d: Record<string, unknown>) => void) => {
    if (busy) return
    setBusy(true); setSaid(null)
    const { error, data } = await b.act({ bill_id: bill.id, ...body })
    setBusy(false)
    if (error) setSaid(error); else { enter(null); then?.(data) }
  }
  const offline = bill.lines.some(l => l.pending)
  const paperTables = b.tables.filter(t => !tablesOn(bill).includes(t.id))

  return <>
    <Head title={bill.label} sub={`${opened(bill.opened_at)}${bill.covers ? ` · ${bill.covers} people` : ''}${bill.number ? ` · ${bill.number}` : ''}`} back={() => mode ? enter(null) : b.setSheet({ view: 'list' })} close={() => b.setSheet(null)} />
    <div style={{ flex: 1, overflowY: 'auto', padding: '0 12px 16px' }}>
      <Late b={b} />
      {busy && <p role="status" style={{ ...dim, margin: '10px 0 0' }}>Saving…</p>}
      {said && <p role="alert" style={{ margin: '10px 0 0', padding: 10, borderRadius: 10, background: '#5B1F1A', color: '#fff', fontSize: 14 }}>{said}</p>}
      {mode === 'pay' && <p style={{ fontSize: 15, margin: '12px 0 0' }}>Tap what this person pays for. The rest stays on the bill.</p>}
      {mode === 'part' && <p style={{ fontSize: 15, margin: '12px 0 0' }}>Tap what goes on the other bill.</p>}

      {(mode === null || choosing) && groups.map(g => (
        <section key={g}>
          {(groups.length > 1 || g > 0) && <h2 style={h2}>{g ? `Course ${g}` : 'No course'}</h2>}
          <div style={{ ...card, marginTop: groups.length > 1 || g > 0 ? 0 : 12 }}>
            {bill.lines.filter(l => (l.course ?? 0) === g).map((l, i) => {
              const n = take[l.id] ?? 0, opts = optionTexts(l.modifiers).filter(o => !l.product_name.includes(o))
              return (
                <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderTop: i ? '1px solid var(--border-subtle)' : 'none', minHeight: 44 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, overflowWrap: 'anywhere' }}><strong>{l.quantity} ×</strong> {l.product_name}</div>
                    {opts.length > 0 && <div style={dim}>{opts.join(', ')}</div>}
                    {l.item_notes && <div style={{ fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere' }}>Note: {l.item_notes}</div>}
                    <div style={dim}>{l.seat_number ? `Seat ${l.seat_number} · ` : ''}{l.pending ? 'Not sent yet: no connection' : l.ready ? 'Ready' : l.sent_at ? `Sent ${clock(l.sent_at)}` : 'On hold'}</div>
                  </div>
                  <span style={{ fontSize: 15, whiteSpace: 'nowrap' }}>{money(l.line_total)}</span>
                  {choosing ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      {n > 0 && l.quantity > 1 && <button type="button" aria-label={`One less ${l.product_name}`} style={{ ...btn, width: 44, padding: 0 }} onClick={() => setTake(t => ({ ...t, [l.id]: n - 1 }))}>−</button>}
                      <button type="button" disabled={l.pending} aria-label={`${l.product_name}, ${n} of ${l.quantity} chosen`} style={{ ...(n > 0 ? main : btn), minWidth: 56, padding: '0 8px' }} onClick={() => setTake(t => ({ ...t, [l.id]: n >= l.quantity ? 0 : n + 1 }))}>{l.quantity > 1 ? `${n}/${l.quantity}` : n ? 'Yes' : 'Tap'}</button>
                    </div>
                  ) : !l.pending && <button type="button" aria-label={`Take off ${l.product_name}`} style={{ ...btn, width: 44, padding: 0 }} onClick={() => { setSaid(null); setOff({ line: l, reason: '' }) }}>−</button>}
                </div>)
            })}
          </div>
        </section>
      ))}
      {bill.lines.length === 0 && mode === null && <p style={{ fontSize: 15 }}>Nothing on this bill.</p>}

      {off && mode === null && (
        <div style={{ ...card, padding: 12, marginTop: 12 }}>
          <p style={{ margin: '0 0 8px', fontSize: 15 }}>Take 1 × {off.line.product_name} off this bill?{off.line.sent_at ? ' The kitchen will be told.' : ''}</p>
          {off.line.sent_at && !canVoid ? <p style={dim}>It has gone to the kitchen. Someone who can void has to do this.</p> : <>
            <input style={field} value={off.reason} onChange={e => setOff({ ...off, reason: e.target.value })} placeholder="Why (optional)" aria-label="Why" />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="button" style={{ ...main, flex: 1 }} disabled={busy} onClick={() => void run({ op: 'quantity', line_id: off.line.id, from: off.line.quantity, to: off.line.quantity - 1, reason: off.reason || null })}>Take off</button>
              <button type="button" style={{ ...btn, flex: 1 }} onClick={() => setOff(null)}>Keep it</button>
            </div></>}
        </div>
      )}

      {mode === null && more.length > 0 && <div style={{ ...card, padding: 12, marginTop: 12, fontSize: 14 }}>{more.map(x => <div key={x.label} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{x.label}</span><span>{money(x.amount)}</span></div>)}</div>}
      {mode === null && bill.paid > 0 && <div style={{ ...card, padding: 12, marginTop: 12, fontSize: 14 }}>{bill.part_payments.map((x, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}><span>Paid {clock(x.at)}, {x.method}</span><span>{money(x.amount)}</span></div>)}</div>}

      {mode === null && held.length > 0 && <>
        <h2 style={h2}>On hold</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {courses.map(c => <button key={c} type="button" disabled={busy} style={{ ...main, flex: '1 1 140px' }} onClick={() => void run({ op: 'fire', send_id: newId(), course: c })}>Send course {c}</button>)}
          {(courses.length !== 1 || held.some(l => !l.course)) && <button type="button" disabled={busy} style={{ ...btn, flex: '1 1 140px' }} onClick={() => void run({ op: 'fire', send_id: newId(), line_ids: held.map(l => l.id) })}>Send everything</button>}
        </div>
      </>}

      {mode === null && <>
        <h2 style={h2}>More</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
          <button type="button" style={btn} disabled={cartCount > 0 || bill.lines.length === 0} onClick={() => onRepeat(bill)}>Same again</button>
          <button type="button" style={btn} disabled={cartCount > 0 || bill.lines.length === 0} onClick={() => onPay(bill, 'split')}>Split between people</button>
          <button type="button" style={btn} disabled={bill.paid > 0 || cartCount > 0 || bill.lines.length === 0} onClick={() => enter('pay')}>Pay for some items</button>
          <button type="button" style={btn} disabled={offline || bill.lines.length === 0} onClick={() => enter('money')}>Pay part of it</button>
          <button type="button" style={btn} onClick={() => enter('bill')}>Show or print bill</button>
          <button type="button" style={btn} disabled={offline} onClick={() => enter('move')}>Move</button>
          {b.tables.length > (bill.table_id ? 1 : 0) && <button type="button" style={btn} disabled={offline} onClick={() => b.setSheet({ view: 'tables', bill: bill.id, table: bill.table_id ?? '' })}>{tablesOn(bill).length > 1 ? 'Change tables' : 'Add tables'}</button>}
          <button type="button" style={btn} disabled={offline || b.bills.length < 2} onClick={() => enter('join')}>Join with another</button>
          <button type="button" style={btn} disabled={offline || bill.paid > 0 || bill.lines.length === 0} onClick={() => enter('part')}>Put items on another bill</button>
          <button type="button" style={btn} disabled={offline} onClick={() => { enter('name'); setText(bill.name ?? ''); setAmount(bill.covers ? String(bill.covers) : '') }}>Name and people</button>
          <button type="button" style={btn} disabled={offline} onClick={() => enter('close')}>{bill.lines.length ? 'Close without paying' : 'Close'}</button>
        </div>
        {cartCount > 0 && <p style={dim}>Send or clear the order on the till first to pay this bill or repeat a round.</p>}
      </>}

      {mode === 'money' && <div style={{ ...card, padding: 12, marginTop: 12 }}>
        <p style={{ margin: '0 0 8px', fontSize: 15 }}>{money(due)} is left. How much now?</p>
        <input style={field} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0.00" aria-label="Amount" />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          {(['cash', 'card'] as const).map(m => { const n = m === 'cash' ? cash5(Number(amount) || 0) : Number(amount) || 0; return <button key={m} type="button" style={{ ...main, flex: 1, opacity: n > 0 ? 1 : 0.5 }} disabled={busy || !(n > 0)} onClick={() => void run({ op: 'part_payment', payment_id: newId(), method: m, amount: n })}>{m === 'cash' ? 'Taken in cash' : 'Paid by card'}{n > 0 ? ` ${money(n)}` : ''}</button> })}
        </div>
        <p style={{ ...dim, margin: '8px 0 0' }}>Take a card payment on your card machine first. It counts as a sale when the whole bill is paid.</p>
      </div>}

      {(mode === 'move' || (mode === 'part' && taken > 0)) && <>
        <h2 style={h2}>{mode === 'move' ? 'Move to' : `${taken} item${taken === 1 ? '' : 's'}, ${money(takenWorth)}: put on`}</h2>
        <form style={{ display: 'flex', gap: 8 }} onSubmit={e => { e.preventDefault(); const name = text.trim(); if (name) void go(null, name) }}>
          <input style={field} value={text} onChange={e => setText(e.target.value)} placeholder="A tab called…" aria-label="Tab name" maxLength={60} />
          <button type="submit" style={{ ...main, flexShrink: 0, opacity: text.trim() ? 1 : 0.5 }} disabled={busy || !text.trim()}>{mode === 'move' ? 'Move' : 'Put'}</button>
        </form>
        <div style={{ display: 'grid', gap: 8, marginTop: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' }}>
          {paperTables.map(t => { const on = b.billForTable(t.id); return <button key={t.id} type="button" disabled={busy} style={{ ...btn, ...card, padding: 8 }} onClick={() => void go(t.id, null)}><span style={{ display: 'block' }}>{t.label}</span>{on && <span style={{ ...dim, fontSize: 12, fontWeight: 400 }}>Joins {money(on.total)}</span>}</button> })}
        </div>
      </>}

      {mode === 'join' && <>
        <h2 style={h2}>Everything on {bill.label} goes onto</h2>
        <div style={{ display: 'grid', gap: 8 }}>{b.bills.filter(x => x.id !== bill.id && !x.pending).map(x => <button key={x.id} type="button" disabled={busy} style={{ ...btn, ...card, display: 'flex', justifyContent: 'space-between' }} onClick={() => void run({ op: 'join', into: x.id }, d => b.setSheet({ view: 'bill', id: String(d.bill_id) }))}><span>{x.label}</span><span>{money(x.total)}</span></button>)}</div>
      </>}

      {mode === 'name' && <div style={{ ...card, padding: 12, marginTop: 12, display: 'grid', gap: 8 }}>
        <label style={dim}>Name{bill.table_id ? ' (optional)' : ''}<input style={{ ...field, marginTop: 4 }} value={text} onChange={e => setText(e.target.value)} maxLength={60} /></label>
        <label style={dim}>People<input style={{ ...field, marginTop: 4 }} inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>
        <button type="button" style={main} disabled={busy} onClick={() => void run({ op: 'rename', name: text.trim() || null, covers: Number(amount) || null })}>Save</button>
      </div>}

      {mode === 'close' && <div style={{ ...card, padding: 12, marginTop: 12 }}>
        {bill.lines.length === 0 ? <button type="button" style={{ ...main, width: '100%' }} disabled={busy} onClick={() => void run({ op: 'close' }, () => b.setSheet({ view: 'list' }))}>Close this bill</button>
          : !canVoid ? <p style={{ margin: 0, fontSize: 15 }}>Someone who can void has to close an unpaid bill.</p> : <>
            <p style={{ margin: '0 0 8px', fontSize: 15 }}>{money(bill.total)} will not be paid. It is kept as a void, with your reason.</p>
            <input style={field} value={text} onChange={e => setText(e.target.value)} placeholder="Why" aria-label="Why" />
            <button type="button" style={{ ...main, width: '100%', marginTop: 8, background: '#8A2B22', opacity: text.trim() ? 1 : 0.5 }} disabled={busy || !text.trim()} onClick={() => void run({ op: 'close', reason: text.trim() }, () => b.setSheet({ view: 'list' }))}>Close without paying</button>
          </>}
      </div>}

      {mode === 'bill' && <div style={{ background: '#fff', color: '#1a1a1a', borderRadius: 12, padding: 16, marginTop: 12, fontSize: 15 }}>
        <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 17 }}>{businessName}</div><div style={{ textAlign: 'center', marginBottom: 12 }}>{bill.label}</div>
        {bill.lines.map(l => <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '3px 0' }}><span style={{ overflowWrap: 'anywhere' }}>{l.quantity} × {l.product_name}</span><span>{money(l.line_total)}</span></div>)}
        <div style={{ borderTop: '1px dashed #999', margin: '8px 0' }} />
        {more.map(x => <div key={x.label} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{x.label}</span><span>{money(x.amount)}</span></div>)}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: 18 }}><span>{bill.paid > 0 ? 'To pay' : 'Total'}</span><span>{money(due)}</span></div>
        {bill.paid > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Already paid</span><span>{money(bill.paid)}</span></div>}
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>GST in the items</span><span>{money(gstIn(bill.lines))}</span></div>
        <p style={{ textAlign: 'center', margin: '12px 0 0' }}>Not paid yet. This is not a tax invoice.</p>
        <button type="button" style={{ ...main, width: '100%', marginTop: 12 }} onClick={() => { if (!printBill(billHtml(bill, businessName, more))) setSaid('The browser stopped the print window. Allow pop-ups for this page.') }}>Print</button>
      </div>}
    </div>

    <div style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid var(--border-subtle)', flexShrink: 0 }}>
      {mode === null && <>
        <button type="button" style={{ ...btn, flex: 1 }} onClick={() => onChoose({ bill_id: bill.id, table_id: bill.table_id, name: bill.name, label: bill.label })}>Add items</button>
        <button type="button" style={{ ...main, flex: 1.4, opacity: cartCount > 0 || bill.lines.length === 0 ? 0.5 : 1 }} disabled={cartCount > 0 || bill.lines.length === 0} onClick={() => onPay(bill, 'all')}>Pay {money(due)}</button>
      </>}
      {mode === 'pay' && <button type="button" style={{ ...main, flex: 1, opacity: taken ? 1 : 0.5 }} disabled={!taken} onClick={() => onPay(bill, 'all', take)}>Pay {money(takenDue)}</button>}
      {mode !== null && mode !== 'pay' && <button type="button" style={{ ...btn, flex: 1 }} onClick={() => enter(null)}>Cancel</button>}
    </div>
  </>

  async function go(table_id: string | null, name: string | null) {
    if (mode === 'move') await run({ op: 'move', table_id, name }, d => b.setSheet({ view: 'bill', id: String(d.bill_id) }))
    else await run({ op: 'part', new_bill_id: newId(), table_id, name, take: bill.lines.filter(l => take[l.id] > 0).map(l => ({ line_id: l.id, from: l.quantity, quantity: take[l.id], new_line_id: newId() })) }, d => b.setSheet({ view: 'bill', id: String(d.new_bill_id) }))
  }
}
