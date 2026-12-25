'use client'
/** Suppliers at the back door. The van carries the next delivery only when there is an order with a date on it. */
import EmptyFigure from './EmptyFigure'
import { useEffect, useState, type ReactNode } from 'react'
import { useReader } from '@/lib/query/use-read'
import { nextDelivery, type DueOrder } from './words'

export interface BaySupplier { id: string; name: string; contact_name?: string | null; email?: string | null; phone?: string | null; product_count?: number | null }
export default function DeliveryBay<S extends BaySupplier>({ suppliers, loading, empty, actions }: { suppliers: S[]; loading: boolean; empty: string; actions: (s: S) => ReactNode }) {
  const [due, setDue] = useState<{ name: string; when: string } | null>(null), read = useReader()
  useEffect(() => {
    let live = true
    read<{ orders?: DueOrder[]; purchase_orders?: DueOrder[] }>('/api/pos/purchase-orders', { what: 'your orders', quiet: true }).then(d => { if (live) setDue(nextDelivery(d.orders ?? d.purchase_orders ?? [], new Date())) }).catch(() => { /* the van stays plain; the list below does not need it */ })
    return () => { live = false }
  }, [read])
  return (
    <div className="sp-dock" data-own="">
      <svg viewBox="0 0 390 212" role="img" aria-label={due ? `Next delivery: ${due.name}, ${due.when}` : 'The back door. No delivery has a date yet.'}>
        <rect x="-800" width="1990" height="212" className="sp-bay" /><path d="M-800 174h1990v38H-800z" fill="#2A302E" /><path d="M-800 174h1990" stroke="#D9F54E" strokeWidth="3" strokeDasharray="18 12" />
        <g transform="translate(18 26)"><rect width="170" height="122" rx="6" fill="#EDE6D2" /><path d="M170 42h38l26 38v42h-64z" fill="#D9CFB4" /><path d="M180 52h24l18 28h-42z" fill="#7FA3B5" />
          <text x="85" y={due ? 60 : 68} textAnchor="middle" className="sp-serif" fontSize="21" fill="#1C3B2F">{!due ? 'Deliveries' : due.name.length > 16 ? due.name.slice(0, 15).trimEnd() + '…' : due.name}</text>{due && <text x="85" y="84" textAnchor="middle" fontSize="14" fill="#4D564D">{due.when}</text>}
          {[44, 196].map(x => <g key={x}><circle cx={x} cy="126" r="20" fill="#0B0E10" /><circle cx={x} cy="126" r="8" fill="#8A938B" /></g>)}</g>
        {[[282, 130], [332, 130], [306, 84]].map(([x, y]) => <g key={x} transform={`translate(${x} ${y})`}><rect width="46" height="44" fill="#B07A3F" /><path d="M0 14h46M0 29h46" stroke="#8A5C2B" strokeWidth="2.5" /></g>)}
      </svg>
      {loading ? <p className="sp-quiet" role="status">Loading…</p> : !suppliers.length ? <p className="sp-quiet"><EmptyFigure name="Stack" />{empty}</p> : <ul>{suppliers.map(s => <li key={s.id}><div><b>{s.name}</b><small>{[s.contact_name, s.phone, s.email].filter(Boolean).join(', ') || 'No contact details'}</small><small>{s.product_count != null ? `${s.product_count} product${s.product_count === 1 ? '' : 's'}` : 'Products not counted'}</small></div><span>{actions(s)}</span></li>)}</ul>}
    </div>
  )
}
