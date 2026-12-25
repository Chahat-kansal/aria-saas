'use client'
/** Sales as the till's own long receipt. Tapping one opens the same details as the list. */
export interface RollSale { id: string; sale_number: string; total_amount: number; payment_method: string | null; status: string; created_at: string; customer_name?: string | null; served_by?: string | null }
export default function SalesRoll({ sales, title, note, at, onOpen }: { at?: string; sales: RollSale[]; title: string; note?: string; onOpen?: (id: string) => void }) {
  const days = new Set(sales.map(s => new Date(s.created_at).toDateString())).size > 1
  return (
    <div className="sp-roll" data-own=""><div className="sp-paper">
      <header><h2>{title}</h2>{note && <small>{note}</small>}</header>
      <ul>{sales.map(s => { const n = Number(s.total_amount) || 0, inside = <>
        <span><b>{days ? new Date(s.created_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) + ', ' : ''}{new Date(s.created_at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}</b><small>{[s.customer_name, s.served_by && `served by ${s.served_by}`].filter(Boolean).join(', ') || 'No name'}</small><small>{s.sale_number}</small></span>
        <span data-bad={s.status === 'voided' || s.status === 'refunded' || n < 0 || undefined}><b>{n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}</b><small>{(s.payment_method ?? 'No payment').replace(/_/g, ' ')}</small><small>{s.status.replace(/_/g, ' ')}</small></span></>
        return <li key={s.id}>{onOpen ? <button type="button" aria-current={at === s.id || undefined} onClick={() => onOpen(s.id)}>{inside}</button> : <div>{inside}</div>}</li> })}</ul>
    </div></div>
  )
}
