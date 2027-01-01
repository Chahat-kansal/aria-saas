'use client'
/** MS-PRICE — who is buying, on the phone till. Shown only in a shop where a customer, a group or members have their own price. */
import { useEffect, useRef, useState } from 'react'
import { useReader } from '@/lib/query/use-read'

export interface MobileBuyer { id: string; name: string }
export default function MobileCustomer({ buyer, onPick, businessId, kept }: { buyer: MobileBuyer | null; onPick: (b: MobileBuyer | null) => void; businessId: string | null; /** Customers with an account, kept on this till for when there is no signal. */ kept?: (q: string) => MobileBuyer[] }) {
  const [q, setQ] = useState(''), [found, setFound] = useState<MobileBuyer[]>([]), [said, setSaid] = useState<string | null>(null)
  const reader = useReader(), read = useRef(reader); read.current = reader
  const own = useRef(kept); own.current = kept
  useEffect(() => {
    setSaid(null); if (q.trim().length < 2) { setFound([]); return }
    let gone = false
    const t = setTimeout(() => {
      read.current<{ customers?: MobileBuyer[] }>(`/api/pos/customers?q=${encodeURIComponent(q.trim())}${businessId ? '&business_id=' + businessId : ''}`, { fresh: true }).then(d => { if (!gone) { setFound((d.customers ?? []).slice(0, 6)); if (!d.customers?.length) setSaid('Nobody found.') } })
        .catch(() => { if (!gone) { const mine = own.current?.(q) ?? []; setFound(mine); setSaid(mine.length ? 'No connection. These customers have an account.' : 'Customers cannot be looked up without a connection. The normal price is charged.') } })
    }, 250)
    return () => { gone = true; clearTimeout(t) }
  }, [q, businessId])
  const row = 'w-full min-h-[44px] px-4 rounded-xl text-sm text-white text-left flex items-center justify-between', line = { background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)' }
  if (buyer) return <div className="px-4 pt-3"><div className={row} style={line}><span className="truncate">{buyer.name}</span><button type="button" onClick={() => onPick(null)} className="min-h-[44px] px-2 underline">Take off</button></div></div>
  return (
    <div className="px-4 pt-3 space-y-1">
      <input aria-label="Customer" placeholder="Customer: name or phone" value={q} onChange={e => setQ(e.target.value)} className={row + ' outline-none placeholder:text-gray-400'} style={{ ...line, fontSize: 16 }} />
      {found.map(c => <button key={c.id} type="button" onClick={() => { onPick({ id: c.id, name: c.name }); setQ('') }} className={row} style={line}>{c.name}</button>)}
      {said && <p role="status" className="text-sm text-gray-300 px-1">{said}</p>}
    </div>
  )
}
