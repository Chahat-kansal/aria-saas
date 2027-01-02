'use client'
/** POS-2 — the order's own strip: where it goes, send it now or hold it, and what is still on its way. */
import { NEWER_SAID } from '@/lib/offline-version'
import type { OpenBills, Target } from './useOpenBills'
import { alreadyPaid, billOf, coursesOf, type HoldRule, type OrderLine } from '@/lib/pos/bill-cart'
import TipPicker, { type Tips } from '@/components/pos/TipPicker'
import { btn, main } from './OpenBillsSheet'

const money = (n: number) => 'A$' + (Number(n) || 0).toFixed(2)
const strip: React.CSSProperties = { padding: '8px 12px', borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 14, display: 'grid', gap: 8 }

export function TabsButton({ bills }: { bills: OpenBills }) {
  if (!bills.on) return null
  const n = bills.bills.length
  return <button type="button" data-added="pos-2" onClick={() => bills.setSheet({ view: 'list' })} className="px-3 rounded-md text-xs whitespace-nowrap flex-shrink-0" style={{ minHeight: 44, fontWeight: 700, color: 'var(--text-primary)', border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'var(--bg-surface)' }}>Tables and tabs{n ? ` (${n})` : ''}</button>
}

export default function SendBar({ bills: b, cart, table, total, training, onSend, onLeave, onTakeBack, onRest, tips }: {
  bills: OpenBills; cart: OrderLine[]; table: { id: string; name: string } | null; total: number; training: boolean
  onSend: (to: Target, rule: HoldRule) => void
  /** Puts a bill that was opened to be paid back on its table. */
  onLeave: () => void
  onTakeBack: (cart: OrderLine[]) => void
  onRest: (method: 'cash' | 'card') => void
  tips: Tips
}) {
  if (!b.on) return null
  const paying = billOf(cart), extra = cart.filter(i => !i.bill), paid = alreadyPaid(paying)
  const at: Target | null = paying ? { bill_id: paying.id, table_id: paying.table_id, name: null, label: paying.label }
    : b.target ?? (table ? { bill_id: null, table_id: table.id, name: null, label: b.tables.find(t => t.id === table.id)?.label ?? table.name } : null)
  const there = at && !paying ? b.bills.find(x => x.id === at.bill_id) ?? (at.table_id ? b.billForTable(at.table_id) : null) : null
  const to: Target | null = at && !paying ? { ...at, label: there?.label ?? b.nameWith(at.table_id, at.label) } : at
  const courses = coursesOf(cart)
  const stuck = b.waiting.filter(w => w.state === 'refused'), late = b.waiting.filter(w => w.state !== 'refused' && (w.state === 'waiting' || w.tries > 1) && w.tries > 0)
  if (!to && extra.length === 0 && !b.notice && stuck.length === 0 && late.length === 0) return null
  return (
    <div data-added="pos-2" style={{ flexShrink: 0 }}>
      {b.notice && <div role="status" style={{ ...strip, background: b.notice.bad ? '#5A3B0C' : '#2D5240', color: '#fff', display: 'flex', alignItems: 'center' }}><span style={{ flex: 1, color: '#fff' }}>{b.notice.text}</span><button type="button" style={{ ...btn, color: '#fff', borderColor: 'rgba(255,255,255,0.5)' }} onClick={() => b.setNotice(null)}>OK</button></div>}
      {late.length > 0 && <div role="alert" style={{ ...strip, background: '#5A3B0C', color: '#fff', display: 'flex', alignItems: 'center' }}><span style={{ flex: 1, color: '#fff' }}>{late.length === 1 ? `${late[0].label}: the order has not reached the kitchen.` : `${late.length} orders have not reached the kitchen.`} {late.find(w => w.reason === NEWER_SAID)?.reason ?? 'Kept here and sent when the till is online.'} Tell the kitchen now.</span><button type="button" style={{ ...btn, color: '#fff', borderColor: 'rgba(255,255,255,0.5)' }} onClick={b.retry}>Try now</button></div>}
      {stuck.map(w => <div key={w.ref} role="alert" style={{ ...strip, background: '#5B1F1A', color: '#fff' }}><span style={{ color: '#fff' }}>{w.label}: not sent. {w.reason}</span><div style={{ display: 'flex', gap: 8 }}>
        <button type="button" disabled={cart.length > 0} style={{ ...btn, flex: 1, color: '#fff', borderColor: 'rgba(255,255,255,0.5)', opacity: cart.length ? 0.5 : 1 }} onClick={() => { const o = b.takeBack(w.ref); if (o) onTakeBack(o.cart as OrderLine[]) }}>Put back on the till</button>
        <button type="button" style={{ ...btn, flex: 1, color: '#fff', borderColor: 'rgba(255,255,255,0.5)' }} onClick={b.retry}>Try again</button></div></div>)}

      {paying ? (
        <div style={strip}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ flex: 1, minWidth: 0, color: 'var(--text-primary)' }}>Paying <strong>{paying.label}</strong>{paid > 0 && <>. {money(paid)} is already paid, <strong>{money(total - paid)}</strong> to go.</>}</span><button type="button" style={btn} onClick={onLeave}>Not now</button></div>
          {paid > 0 && extra.length === 0 && total - paid > 0.005 && <TipPicker tips={tips} total={total - paid} cash={false} />}
          {paid > 0 && extra.length === 0 && total - paid > 0.005 && <div style={{ display: 'flex', gap: 8 }}><button type="button" style={{ ...main, flex: 1 }} onClick={() => onRest('cash')}>Rest in cash {money(Math.round((total - paid) * 20) / 20 + tips.of(total - paid, true))}</button><button type="button" style={{ ...main, flex: 1 }} onClick={() => onRest('card')}>Rest by card {money(total - paid + tips.of(total - paid, false))}</button></div>}
          {extra.length > 0 && <button type="button" style={btn} onClick={() => onSend(to!, 'none')}>Send the {extra.reduce((n, i) => n + i.qty, 0)} new to the kitchen, pay later</button>}
        </div>
      ) : (to || extra.length > 0) && !training && (
        <div style={strip}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', color: 'var(--text-primary)' }}>{to ? <>For <strong>{to.label}</strong></> : 'Pay now, or put it on a table or tab.'}</span>
            {to?.table_id && b.tables.length > 1 && !there?.pending && <button type="button" style={btn} onClick={() => b.setSheet({ view: 'tables', bill: there?.id ?? null, table: to.table_id! })}>Add tables</button>}
            <button type="button" style={btn} onClick={() => b.setSheet({ view: 'choose' })}>{to ? 'Change' : 'Table or tab'}</button>
          </div>
          {to && extra.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {courses.length > 1
              ? <><button type="button" style={{ ...main, flex: '1 1 100%' }} onClick={() => onSend(to, 'later')}>{courses[0] === 0 ? (courses.length === 2 ? `Send now, hold course ${courses[1]}` : 'Send now, hold the courses') : `Send course ${courses[0]}, hold the rest`}</button><button type="button" style={{ ...btn, flex: 1 }} onClick={() => onSend(to, 'none')}>Send all</button></>
              : <button type="button" style={{ ...main, flex: 2 }} onClick={() => onSend(to, 'none')}>Send to kitchen</button>}
            <button type="button" style={{ ...btn, flex: 1 }} onClick={() => onSend(to, 'all')}>Hold</button>
          </div>}
        </div>
      )}
    </div>
  )
}

/** Seat and course for one line of the order. */
export function SeatAndCourse({ bills: b, line, onSet }: { bills: OpenBills; line: OrderLine | undefined; onSet: (o: { seat: number | null; course: number | null }) => void }) {
  if (b.lineAt === null || !line) return null
  const pick = (now: number | null | undefined, max: number, set: (n: number | null) => void) => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>{[null, ...Array.from({ length: max }, (_, i) => i + 1)].map(n => <button key={String(n)} type="button" aria-pressed={(now ?? null) === n} style={{ ...((now ?? null) === n ? main : btn), padding: 0 }} onClick={() => set(n)}>{n ?? 'None'}</button>)}</div>
  return (
    <div role="dialog" aria-modal="true" aria-label="Seat and course" data-added="pos-2" onClick={() => b.setLineAt(null)} style={{ position: 'fixed', inset: 0, zIndex: 910, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(440px, 100%)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', borderRadius: '16px 16px 0 0', padding: 16, display: 'grid', gap: 10 }}>
        <strong style={{ fontSize: 16 }}>{line.label ?? line.product.name}</strong>
        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Course</span>{pick(line.course, 4, n => onSet({ seat: line.seat ?? null, course: n }))}
        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Seat</span>{pick(line.seat, 9, n => onSet({ seat: n, course: line.course ?? null }))}
        <button type="button" style={main} onClick={() => b.setLineAt(null)}>Done</button>
      </div>
    </div>
  )
}
