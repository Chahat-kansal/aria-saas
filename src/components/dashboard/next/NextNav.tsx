'use client'
/** NEW LOOK — the menu. It is given the same links, counts, locks and actions as today's sidebar and only draws them differently. */
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, ChevronDown, ChevronsUpDown, House, LayoutGrid, Lock, LogOut, Megaphone, Package, PanelLeftClose, PanelLeftOpen, Plane, RotateCcw, Search, Settings, Sparkles, Store, UserRound, Users, Wallet, Warehouse, X } from 'lucide-react'
import { setLook } from '@/lib/ui/look'
import { areaOf, groupByArea, UNLISTED, type Area, type NavLink } from './areas'

const ICON: Record<Area, typeof House> = { Home: House, Till: Store, Stock: Package, Customers: Users, Team: CalendarDays, Money: Wallet, Marketing: Megaphone, Warehouse, Visa: Plane, Settings }
const ic = { size: 18, strokeWidth: 1.6, 'aria-hidden': true } as const
export const OPEN_EVERYTHING = 'aria:everything'

interface Biz { id: string; name: string; industry?: string | null; owner_name?: string | null; city?: string | null }
export interface NextNavProps {
  items: NavLink[]; more: NavLink[]; counts: (href: string) => number; locked: (i: NavLink) => boolean
  business: Biz; kind: string; businesses: Biz[]; switching: string | null; onSwitch: (id: string) => void
  plan: { title: string; sub: string }; health: { score: number; grade: string } | null; healthNeedsData: boolean
  collapsed: boolean; setCollapsed: (c: boolean) => void; onNavigate?: () => void; signingOut: boolean; onSignOut: () => void
}

export default function NextNav(p: NextNavProps) {
  const path = usePathname() ?? ''
  const groups = useMemo(() => groupByArea(p.items.filter(i => i.href !== '/dashboard/ask-aria')), [p.items])
  // The closest link only: on Messages, "Messages" is lit and "Customer inbox" above it is not.
  const fits = (href: string) => { const h = href.split(/[?#]/)[0]; return path === h || (h !== '/dashboard' && path.startsWith(h + '/')) }
  const nearest = p.items.filter(i => fits(i.href)).reduce((best, i) => Math.max(best, i.href.split(/[?#]/)[0].length), 0)
  const on = (href: string) => fits(href) && !href.includes('?') && href.split(/[?#]/)[0].length === nearest
  const here = areaOf(path), [open, setOpen] = useState<Area | null>(here), [switcher, setSwitcher] = useState(false), [all, setAll] = useState(false)
  useEffect(() => { setOpen(here) }, [here])
  // The desktop menu owns the "Everything" sheet; the phone drawer's copy only asks for it.
  useEffect(() => { if (p.onNavigate) return; const f = () => setAll(true); window.addEventListener(OPEN_EVERYTHING, f); return () => window.removeEventListener(OPEN_EVERYTHING, f) }, [p.onNavigate])
  const small = p.collapsed && !p.onNavigate
  const count = (href: string) => { const n = p.counts(href); return n > 0 ? <em title={`${n} waiting`}>{n > 99 ? '99+' : n}</em> : null }
  const link = (i: NavLink) => {
    const locked = p.locked(i)
    return (
      <Link key={i.href + i.label} href={locked ? `/dashboard/billing?upgrade=${i.flag}` : i.href} target={locked ? undefined : i.target} rel={!locked && i.target === '_blank' ? 'noopener noreferrer' : undefined}
        onClick={() => { setAll(false); if (i.target !== '_blank' || locked) p.onNavigate?.() }} aria-current={on(i.href) ? 'page' : undefined} className="nx-sub">
        <span>{i.label}</span>{locked ? <Lock size={14} strokeWidth={1.6} aria-label="Upgrade to unlock" /> : count(i.href)}
      </Link>
    )
  }
  return (
    <aside className="nx-rail" data-small={small || undefined} aria-label="Main menu">
      <div className="nx-top">
        <button type="button" className="nx-biz" aria-expanded={switcher} onClick={() => setSwitcher(s => !s)} title={p.business.name}>
          <span className="nx-logo"><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17 10 3l7 14M6.4 11.5h7.2" /></svg></span>
          {!small && <><span className="nx-name">{p.business.name}<small>{p.kind}</small></span><ChevronsUpDown size={16} strokeWidth={1.6} aria-hidden="true" /></>}
        </button>
        {p.onNavigate && <button type="button" className="nx-ico" onClick={p.onNavigate} aria-label="Close menu"><X {...ic} /></button>}
      </div>
      {switcher && (
        <div className="nx-pop">
          {p.businesses.map(b => <button type="button" key={b.id} disabled={p.switching === b.id} aria-current={b.id === p.business.id || undefined} onClick={() => p.onSwitch(b.id)}><span>{b.name}<small>{b.industry}</small></span>{p.switching === b.id ? 'Opening' : b.id === p.business.id ? 'Open' : ''}</button>)}
          <Link href="/businesses" onClick={() => setSwitcher(false)}>Manage all businesses</Link>
        </div>
      )}
      <nav>
        <Link data-tour="ask_aria" href="/dashboard/ask-aria" className="nx-nav" aria-current={on('/dashboard/ask-aria') ? 'page' : undefined} onClick={p.onNavigate} title="Ask Aria"><Sparkles {...ic} />{!small && <span>Ask Aria</span>}</Link>
        {groups.map(({ area, items }) => {
          const Ic = ICON[area], n = items.reduce((a, i) => a + (p.locked(i) ? 0 : p.counts(i.href)), 0), shown = open === area && !small
          return (
            <div key={area}>
              <button type="button" className="nx-nav" data-here={here === area || undefined} aria-expanded={shown} title={area} onClick={() => { if (small) p.setCollapsed(false); setOpen(shown ? null : area) }}>
                <Ic {...ic} />{!small && <><span>{area}</span>{!shown && n > 0 && <em>{n > 99 ? '99+' : n}</em>}<ChevronDown size={15} strokeWidth={1.6} aria-hidden="true" className="nx-chev" /></>}
              </button>
              {shown && <div className="nx-group">{items.map(link)}</div>}
            </div>
          )
        })}
      </nav>
      <div className="nx-foot">
        <button type="button" className="nx-nav" onClick={() => { window.dispatchEvent(new Event(OPEN_EVERYTHING)); p.onNavigate?.() }} title="Everything"><LayoutGrid {...ic} />{!small && <span>Everything</span>}</button>
        {!small && (
          <Link href="/dashboard/billing" className="nx-plan" onClick={p.onNavigate}><span>{p.plan.title}<small>{p.plan.sub}</small></span>
            {p.health ? <span className="nx-health" title={`Business health ${p.health.score} out of 100`}>{p.health.grade}<small>health</small></span> : p.healthNeedsData ? <span className="nx-health" title="Not enough data yet. Add products or make a sale"><small>Health needs data</small></span> : null}
          </Link>
        )}
        <div className="nx-me">
          {!small && <span className="nx-name">{p.business.owner_name || p.business.name}<small>{p.business.city}</small></span>}
          <Link href="/dashboard/settings" className="nx-ico" title="Business settings" aria-label="Business settings" onClick={p.onNavigate}><Settings {...ic} /></Link>
          <Link href="/profile" className="nx-ico" title="Account and profile" aria-label="Account & profile" onClick={p.onNavigate}><UserRound {...ic} /></Link>
          <button type="button" className="nx-ico" title="Sign out" aria-label="Sign out" disabled={p.signingOut} onClick={p.onSignOut}><LogOut {...ic} /></button>
        </div>
        <div className="nx-me">
          <button type="button" className="nx-back" onClick={() => setLook('now')} title="Back to the current look"><RotateCcw size={15} strokeWidth={1.6} aria-hidden="true" />{!small && 'Current look'}</button>
          {!p.onNavigate && <button type="button" className="nx-ico" onClick={() => p.setCollapsed(!p.collapsed)} title={small ? 'Expand sidebar ([)' : 'Collapse sidebar ([)'} aria-label={small ? 'Expand sidebar' : 'Collapse sidebar'}>{small ? <PanelLeftOpen {...ic} /> : <PanelLeftClose {...ic} />}</button>}
        </div>
      </div>
      {/* On the page itself, not in here: on a phone this copy of the menu is hidden, and so would be anything inside it. */}
      {all && createPortal(<Everything items={p.items} more={p.more} industry={p.business.industry ?? ''} link={link} close={() => setAll(false)} />, document.body)}
    </aside>
  )
}

/** Every page this business has, including the ones no menu has ever linked to. */
function Everything({ items, more, industry, link, close }: { items: NavLink[]; more: NavLink[]; industry: string; link: (i: NavLink) => React.ReactNode; close: () => void }) {
  const [q, setQ] = useState('')
  const all = useMemo(() => {
    const have = new Set(items.map(i => i.href)), kind: Partial<Record<Area, string>> = { Warehouse: 'warehouse', Visa: 'visa' }
    const rest = [...more, ...UNLISTED].filter(u => { const only = kind[areaOf(u.href)]; if (have.has(u.href) || (only && only !== industry)) return false; have.add(u.href); return true })
    return [...items, ...rest]
  }, [items, more, industry])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [close])
  const groups = groupByArea(all).map(g => ({ ...g, items: g.items.filter(i => `${g.area} ${i.label}`.toLowerCase().includes(q.trim().toLowerCase())) })).filter(g => g.items.length)
  return (
    <div className="nx-all" role="dialog" aria-modal="true" aria-label="Everything in Aria">
      <header><h1>Everything in Aria</h1><span>{all.length} pages</span><label><Search size={16} strokeWidth={1.6} aria-hidden="true" /><input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Find a page" aria-label="Find a page" /></label><button type="button" className="nx-ico" onClick={close} aria-label="Close"><X {...ic} /></button></header>
      <div className="nx-grid">{groups.map(g => { const Ic = ICON[g.area]; return <section key={g.area}><h2><Ic {...ic} />{g.area}</h2>{g.items.map(link)}</section> })}{!groups.length && <p>No page has that name.</p>}</div>
    </div>
  )
}
