'use client'
/** The Register screen as the shop itself, for devices that picked a till design. Same facts and same actions as the screen in app/pos/page.tsx, which hands them all in. */
import './shop-register.css'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { BarChart3, ScanBarcode, Sparkles, UserRound } from 'lucide-react'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { useMode } from '@/lib/pos/till-design'
import { doorTime } from './door-time'
import ShopScene from './ShopScene'

const money = (v: number) => '$' + (Number(v) || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export type ShopRegisterProps = { businessName: string } & (
  | { open: false; float: string; setFloat: (v: string) => void; error: string | null; opening: boolean; onOpen: () => void }
  | { open: true; revenue: number; sales: number; average: number; cash: number; best: string | null; low: number; since: string; by: string | null; user: string | null; onSwitch: () => void; onClose: () => void; onSale: () => void; insight: string | null; week: { empty: boolean; chart: ReactNode } | null })

export default function ShopRegister(p: ShopRegisterProps) {
  const [mode] = useMode(), food = /caf|coffee|rest|baker|food|bar|pub|kitchen|pizz/i.test(String(useBusiness()?.industry ?? ''))
  const sales = p.open ? `${p.sales} transaction${p.sales === 1 ? '' : 's'}` : ''
  return (
    <div className="shopf" data-own data-open={p.open || undefined}>
      <ShopScene name={p.businessName} open={p.open} day={mode === 'light'} food={food} since={p.open ? doorTime(p.since) : null} revenue={p.open ? money(p.revenue) : ''} sales={sales} low={p.open ? p.low : 0} />
      <div className="shopf-in">
        {!p.open ? (
          <form className="shopf-main" onSubmit={e => { e.preventDefault(); if (!p.opening) p.onOpen() }}>
            <label htmlFor="shopf-float">Opening float: how much cash is in the drawer to start?</label>
            <div className="shopf-float"><span>$</span><input id="shopf-float" type="number" min="0" step="0.01" inputMode="decimal" value={p.float} onChange={e => p.setFloat(e.target.value)} autoFocus /></div>
            {p.error && <p role="alert" className="shopf-error">{p.error}</p>}
            <button type="submit" className="shopf-go" disabled={p.opening}>{p.opening ? 'Opening…' : 'Open register'}</button>
            <p className="shopf-note">You can close the register at any time from the terminal</p>
          </form>
        ) : <>
          <div className="shopf-main">
            <dl>
              <div><dt>Avg basket</dt><dd>{p.sales > 0 ? money(p.average) : '—'}</dd><small>per transaction</small></div>
              <div><dt>Est. cash in drawer</dt><dd>{money(p.cash)}</dd><small>float + cash sales</small></div>
              <div><dt>Best seller</dt><dd data-words>{p.best ?? '—'}</dd><small>busiest recent session</small></div>
            </dl>
            <button type="button" className="shopf-go" onClick={p.onSale}>New sale</button>
          </div>
          <div className="shopf-rows">
            <div><UserRound size={21} strokeWidth={1.6} aria-hidden /><p><b>Opened {p.since}{p.by ? ` by ${p.by}` : ''}</b>{p.user && <small>Now: {p.user} <button type="button" className="shopf-link" onClick={p.onSwitch} aria-label="Switch POS user">switch</button></small>}</p><button type="button" className="shopf-close" onClick={p.onClose}>Close register</button></div>
            <Link href="/pos/mobile"><ScanBarcode size={21} strokeWidth={1.6} aria-hidden /><p><b>Mobile selling</b><small>Point your phone camera at any product barcode to add it to a sale instantly. Sales are queued offline when there&apos;s no internet.</small></p><em>Open</em></Link>
            {p.insight && <div><Sparkles size={21} strokeWidth={1.6} aria-hidden /><p><b>Aria</b><small>{p.insight}</small></p></div>}
            {p.week && <div data-tall={!p.week.empty || undefined}><BarChart3 size={21} strokeWidth={1.6} aria-hidden /><p><b>Last 7 days</b>{p.week.empty && <small>No closed register sessions in the last 7 days. This chart fills in each time you close the register.</small>}</p>{!p.week.empty && <div className="shopf-chart">{p.week.chart}</div>}</div>}
          </div>
        </>}
      </div>
    </div>
  )
}
