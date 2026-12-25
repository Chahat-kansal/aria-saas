'use client'
/** NEW LOOK — the bar above every page, and the phone's bottom tabs. */
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { House, Menu, Newspaper, Package, Search, Sparkles, Store } from 'lucide-react'
import { OPEN_COMMAND_EVENT } from '@/components/aria/AriaCommandBar'
import { showAriaBriefing } from '@/components/dashboard/DailyBriefingModal'
import { SchedulePDFButton } from '@/components/dashboard/SchedulePDFButton'

export function NextBar({ onMenu, menuOpen }: { onMenu: () => void; menuOpen: boolean }) {
  return (
    <header className="nx-bar">
      <button type="button" className="nx-btn nx-menu" onClick={onMenu} aria-label="Open the menu" aria-expanded={menuOpen} aria-controls="aria-mobile-nav"><Menu size={20} strokeWidth={1.6} aria-hidden="true" /></button>
      <button type="button" className="nx-find" onClick={() => window.dispatchEvent(new Event(OPEN_COMMAND_EVENT))} aria-label="Search pages and past threads"><Search size={16} strokeWidth={1.6} aria-hidden="true" /><span>Search or ask</span><kbd>Ctrl K</kbd></button>
      <span className="nx-gap" />
      <SchedulePDFButton />
      <button type="button" className="nx-btn" onClick={() => showAriaBriefing()} aria-label="Daily briefing"><Newspaper size={16} strokeWidth={1.6} aria-hidden="true" />Briefing</button>
    </header>
  )
}

const TABS = [['/dashboard', House, 'Home'], ['/dashboard/ask-aria', Sparkles, 'Ask'], ['/pos/terminal', Store, 'Till'], ['/dashboard/inventory', Package, 'Stock']] as const
export function NextTabs({ onMenu, hasTill, menuRef, menuOpen }: { onMenu: () => void; hasTill: boolean; menuRef: React.RefObject<HTMLButtonElement>; menuOpen: boolean }) {
  const path = usePathname() ?? ''
  return (
    <nav className="nx-tabs" aria-label="Main">
      {TABS.filter(t => hasTill || t[2] !== 'Till').map(([href, Ic, label]) => <Link key={href} href={href} aria-current={(href === '/dashboard' ? path === href : path.startsWith(href)) ? 'page' : undefined}><Ic size={21} strokeWidth={1.6} aria-hidden="true" />{label}</Link>)}
      <button type="button" ref={menuRef} onClick={onMenu} aria-label="Open navigation" aria-expanded={menuOpen} aria-controls="aria-mobile-nav"><Menu size={21} strokeWidth={1.6} aria-hidden="true" />More</button>
    </nav>
  )
}
