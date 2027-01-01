'use client'
/**
 * MS-BOOK (M103) — "On account" at the till, for both tills. Nothing here is asked of the server while a sale is being paid: the list of accounts is fetched when the
 * till opens and when a customer with an account is picked, and the last answer is kept for when there is no signal. A shop with no accounts makes no request at all.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ManagerPinModal } from '@/components/pos/ManagerPinModal'
import { tillAsk, type TillAccount, type TillAsk } from '@/lib/accounts/rules'
import type { UnsavedSales } from '@/lib/pos/unsaved-sales'

/** What of a sale goes on the account: all of it, or some shares of a split bill. */
export function onAccountCents(s: { payment_method: string; total: number; shares?: Array<{ method: string; amount: number }> }): number {
  let n = s.payment_method === 'account' ? Math.round(s.total * 100) : 0; for (const x of s.shares ?? []) if (x.method === 'account') n += Math.round(x.amount * 100); return n
}
export interface House { account: TillAccount | null; ask: (total: number) => TillAsk | null; sold: (customerId: string, cents: number, ref: string) => void; find: (q: string) => TillAccount[] }
export function useHouseAccounts(o: { on: boolean; customerId: string | null; load: () => Promise<Response>; sales: UnsavedSales | null; /** The phone till keeps its unsent sales in its own list. */ unsent?: () => Array<{ ref: string; customerId: string | null; cents: number }> }): House {
  const [list, setList] = useState<{ rows: TillAccount[]; at: number } | null>(null), [live, setLive] = useState(false)
  const sold = useRef<Array<{ id: string; cents: number; ref: string; at: number }>>([]), now = useRef(o); now.current = o
  const fetchList = useCallback(() => {
    const asked = Date.now()
    now.current.load().then(async r => {
      if (!r.ok) throw new Error(String(r.status))
      const d = await r.json() as { accounts?: TillAccount[]; as_of?: string }, said = Date.parse(d.as_of ?? '') || asked
      // A kept copy says when it was made; a fresh one is as old as the question.
      const fresh = Math.abs(asked - said) < 120_000 && navigator.onLine !== false
      setList({ rows: d.accounts ?? [], at: fresh ? asked : said }); setLive(fresh)
    }).catch(() => setLive(false))
  }, [])
  const { on, customerId } = o, mine = !!customerId && !!list?.rows.some(r => r.id === customerId)
  useEffect(() => { if (on) fetchList() }, [on, fetchList])
  useEffect(() => { if (on && mine) fetchList() }, [on, mine, customerId, fetchList])
  const account = on && customerId ? list?.rows.find(r => r.id === customerId) ?? null : null
  return {
    account,
    ask: total => {
      if (!account || !list) return null
      let waiting = 0
      const counted = new Set<string>()
      for (const s of now.current.sales?.all() ?? []) { const cents = s.state !== 'saved' && s.after.customer?.id === account.id ? onAccountCents(s.after) : 0; if (cents > 0) { counted.add(s.ref); waiting += cents } }
      for (const s of now.current.unsent?.() ?? []) if (s.customerId === account.id) { counted.add(s.ref); waiting += s.cents }
      for (const s of sold.current) if (s.id === account.id && s.at > list.at && !counted.has(s.ref)) waiting += s.cents
      return tillAsk(account, Math.round(total * 100), waiting, list.at, live && navigator.onLine !== false, Date.now())
    },
    sold: (id, cents, ref) => { sold.current = [...sold.current.slice(-200), { id, cents, ref, at: Date.now() }] },
    find: q => { const s = q.trim().toLowerCase(), n = s.replace(/\D/g, ''); return (list?.rows ?? []).filter(r => r.name.toLowerCase().includes(s) || (n.length > 3 && (r.phone ?? '').replace(/\D/g, '').includes(n.replace(/^0/, '')))).slice(0, 8) },
  }
}

export function HouseAccountPay({ house, total, busy, onPay }: { house: House; total: number; busy: boolean; onPay: (managerToken: string | null) => void }) {
  const [pin, setPin] = useState(false), a = house.ask(total)
  if (!a || !house.account) return <p data-added="ms-book" style={{ fontSize: 15, color: 'var(--text-secondary)' }}>Put a customer with an account on this sale first.</p>
  const manager = a.asks && !a.old
  return (
    <div data-added="ms-book" data-testid="on-account" style={{ width: 320, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 14, textAlign: 'center' }}>
      <p style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>{house.account.name}</p>
      <p role={a.asks ? 'alert' : undefined} style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: a.asks ? 'var(--destructive)' : 'var(--text-secondary)' }}>{a.words}</p>
      {a.old && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)' }}>{a.old}{a.asks ? ' A manager’s PIN cannot be checked without a connection. You can still sell, and the owner will be told.' : ''}</p>}
      <button type="button" disabled={busy} onClick={() => (manager ? setPin(true) : onPay(null))}
        style={{ minHeight: 56, borderRadius: 14, border: 'none', background: '#2D5240', color: '#fff', fontFamily: 'inherit', fontSize: 16, fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1 }}>
        {busy ? 'Saving…' : manager ? 'Ask a manager' : `Put A$${total.toFixed(2)} on account`}
      </button>
      {pin && <ManagerPinModal title="Over the account limit" message={a.words} onClose={() => setPin(false)} onSuccess={t => { setPin(false); onPay(t) }} />}
    </div>
  )
}
