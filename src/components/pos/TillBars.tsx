'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ManagerPinModal } from '@/components/pos/ManagerPinModal'
import { PickPrinter } from '@/components/pos/PrinterChoice'
import OpenDrawerDialog from '@/components/pos/OpenDrawerDialog'
import type { TillHardware } from '@/components/pos/useTillHardware'
import type { RegisterOp, RegisterOutbox } from '@/lib/pos/register-outbox'

const wrap: React.CSSProperties = { position: 'relative', zIndex: 60, flexShrink: 0, background: '#3A2A12', borderBottom: '1px solid #D4A95E', color: '#F6E7CB', fontFamily: "'Inter',system-ui,sans-serif", padding: '8px 12px', fontSize: 14, lineHeight: 1.45, maxHeight: '55vh', overflowY: 'auto' }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 10, fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', border: '1px solid rgba(212,169,94,0.5)', background: 'transparent', color: '#F6E7CB', display: 'inline-flex', alignItems: 'center' }
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }

/** M66 — what the printer or drawer needs from a person. The sale is not held up by any of it. */
export function TillHardwareBar({ hw }: { hw: TillHardware }) {
  const { trouble, kitchen, asking } = hw.view
  return (
    <>
      {trouble && (
        <div role="alert" data-added="m66" style={wrap}>
          <strong>{trouble.what === 'receipt' ? 'The receipt did not print.' : 'The cash drawer did not open.'}</strong> {trouble.why} The sale is not affected.
          {trouble.none && <PickPrinter job="receipt" onChosen={hw.printLast} />}
          <div style={row}>
            <button type="button" style={btn} onClick={() => (trouble.what === 'receipt' ? hw.printLast() : void hw.drawer())}>{trouble.what === 'receipt' ? 'Print again' : 'Try again'}</button>
            <Link href="/pos/settings/hardware" style={{ ...btn, textDecoration: 'none' }}>Printer settings</Link>
            <button type="button" style={btn} onClick={hw.view.clear}>Dismiss</button>
          </div>
        </div>
      )}
      {kitchen.problem && (
        <div role="alert" data-added="m66" style={wrap}>
          <strong>Kitchen printer: {kitchen.waiting === 1 ? '1 docket has' : `${kitchen.waiting} dockets have`} not printed.</strong> {kitchen.problem} {kitchen.waiting === 1 ? 'It prints' : 'They print'} by {kitchen.waiting === 1 ? 'itself' : 'themselves'} when the printer is ready. Tell the kitchen now.
          <div style={row}><button type="button" style={btn} onClick={hw.kitchenNow}>Try now</button><Link href="/pos/settings/hardware" style={{ ...btn, textDecoration: 'none' }}>Printer settings</Link></div>
        </div>
      )}
      {asking && <OpenDrawerDialog businessId={hw.view.businessId} posUserId={hw.view.posUserId} mayOpen={hw.view.mayOpen} sent={hw.view.sent} onClose={hw.view.closeAsk} />}
    </>
  )
}

const when = (iso: string | null | undefined) => { if (!iso) return 'an unknown time'; const d = new Date(iso); return (d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ') + d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) }
const cents = (n: number | null | undefined) => (n === null || n === undefined ? 'unknown' : `A$${(n / 100).toFixed(2)}`)
const dollars = (n: unknown) => `A$${(Number(n) || 0).toFixed(2)}`

/** M62 — the register opened or closed with no signal: what is waiting, and the questions only a person can answer. */
export function RegisterBar({ register }: { register: RegisterOutbox }) {
  // Plain state for the same reason as UnsavedSalesBar: it must not render ahead of a sale.
  const [ops, setOps] = useState<RegisterOp[]>(register.waiting)
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null), [pin, setPin] = useState<{ ref: string; what: 'use_mine' | 'count_again' } | null>(null)
  useEffect(() => { const look = () => setOps(o => { const n = register.waiting(); return o.length === 0 && n.length === 0 ? o : n }); const off = register.subscribe(look); register.start(); look(); return () => { off(); register.stop() } }, [register])
  const reg = ops.filter(o => o.kind !== 'note')
  if (reg.length === 0) return null
  const act = async (ref: string, what: Parameters<RegisterOutbox['answer']>[1], token?: string) => { setBusy(true); setSaid(null); setSaid(await register.answer(ref, what, token)); setBusy(false) }
  const B = ({ o, what, children }: { o: RegisterOp; what: Parameters<RegisterOutbox['answer']>[1]; children: React.ReactNode }) => <button type="button" disabled={busy} style={btn} onClick={() => (what === 'use_mine' || what === 'count_again' ? setPin({ ref: o.ref, what }) : void act(o.ref, what))}>{children}</button>
  const waiting = reg.filter(o => !o.question)
  return (
    <div role="alert" data-added="m62" style={wrap}>
      {waiting.length > 0 && (
        <div>
          {waiting.map(o => <div key={o.ref}><strong>{o.kind === 'open' ? `Register opened here at ${when(o.at)}` : `Register closed here at ${when(o.at)}, ${dollars(o.body.closing_float)} counted`}: kept on this till, not on the server yet.</strong> {o.state === 'sending' ? 'Sending it now…' : o.reason ?? (reg.some(q => q.question) ? 'It waits for your answer below.' : '')}</div>)}
          <div style={row}><button type="button" style={btn} onClick={() => void register.retry()}>Send now</button></div>
        </div>
      )}
      {reg.map(o => {
        const q = o.question; if (!q) return null
        return (
          <div key={o.ref} style={{ paddingTop: 6 }}>
            {q.type === 'open_elsewhere' && <>
              <strong>Is this the same cash drawer?</strong> A register was already opened on another till at {when(q.other.opened_at)} with {dollars(q.other.opening_float)}. You opened one here at {when(o.at)} with {dollars(o.body.opening_float)}. Sales made here wait on this till until you answer.
              <div style={row}><B o={o} what="join">Same drawer: use the other one&apos;s float of {dollars(q.other.opening_float)}</B><B o={o} what="try_again">The other one is closed now, open mine</B></div>
            </>}
            {q.type === 'close_joined' && <>
              <strong>Close the shared register?</strong> You counted {dollars(o.body.closing_float)} here at {when(o.at)}, with no signal. It is the same register another till opened. Closing it closes it for them too.
              <div style={row}><B o={o} what="close_theirs">Close it with {dollars(o.body.closing_float)}</B><B o={o} what="leave">Leave it open</B></div>
            </>}
            {q.type === 'closed_elsewhere' && <>
              <strong>Which count is right?</strong> This register was closed on another till at {when(q.closed.closed_at)}: {cents(q.closed.actual_cash_cents)} counted, {cents(q.closed.expected_cash_cents)} expected. You counted {dollars(o.body.closing_float)} here at {when(o.at)}. Nothing has been changed.
              <div style={row}><B o={o} what="keep_theirs">Keep {cents(q.closed.actual_cash_cents)}</B><B o={o} what="use_mine">Use {dollars(o.body.closing_float)} (manager PIN)</B></div>
            </>}
            {q.type === 'late' && <>
              <strong>{q.sales === 1 ? 'A sale' : `${q.sales} sales`} from this till arrived after the register was closed</strong> at {when(q.late.closed_at)}. {q.sales === 1 ? 'It is' : 'They are'} saved. The drawer was counted at {cents(q.late.counted_cents)} against {cents(q.late.expected_then_cents)} expected. With {q.sales === 1 ? 'this sale' : 'these sales'} it should have held {cents(q.late.expected_now_cents)}.
              <div style={row}><B o={o} what="count_again">Correct what was expected (manager PIN)</B><B o={o} what="leave">Leave the close as it was</B></div>
            </>}
          </div>
        )
      })}
      {said && <div role="status" style={{ marginTop: 8, color: '#F2A29B' }}>{said}</div>}
      {pin && <ManagerPinModal title="Change a finished count" message="The old figures are kept in the audit log." onClose={() => setPin(null)} onSuccess={t => { const p = pin; setPin(null); void act(p.ref, p.what, t) }} />}
    </div>
  )
}
