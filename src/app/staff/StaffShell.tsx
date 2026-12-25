'use client'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { askNew, onNew } from '@/components/staff-app/new-count'
import { clearKept, SignOutAll, useStillIn } from '@/components/staff-app/StillIn'
import { listenForInstall, OfflineStrip } from '@/components/staff-app/Install'

const DEEP  = '#2D5240'
const LINE  = '#e6ece8'

const ICON: Record<string, ReactNode> = {
  home: <><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v10h13V10" /></>,
  shifts: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  hours: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>,
  wallet: <><path d="M4 7.5h14.5a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2.5 2.5 0 0 1-2.5-2.5V6.5A2.5 2.5 0 0 1 6 4h11v3.5" /><path d="M20.5 12H16a1.75 1.75 0 0 0 0 3.5h4.5" /></>,
  inbox: <><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="m4.5 7.5 7.5 6 7.5-6" /></>,
  more: <><circle cx="5.5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="18.5" cy="12" r="1.4" /></>,
}
// TEAM-1 — tabs a thumb can hit (TEAM-2: six with Wallet, still over 50px wide on the smallest phone). Leave, availability, training and certificates are one tap away under More.
function BottomNav() {
  const pathname = usePathname() ?? ''
  const tabs = [
    { href: '/staff/portal', label: 'Home', icon: 'home' },
    { href: '/staff/portal/schedule', label: 'Shifts', icon: 'shifts' },
    { href: '/staff/portal/timesheets', label: 'Hours', icon: 'hours' },
    { href: '/staff/portal/wallet', label: 'Wallet', icon: 'wallet' },
    { href: '/staff/portal/messages', label: 'Inbox', icon: 'inbox' },
    { href: '/staff/portal/more', label: 'More', icon: 'more' },
  ]
  const here = pathname === '/staff/portal/chat' ? '/staff/portal/messages' : pathname.startsWith('/staff/payslip') ? '/staff/portal/wallet' : tabs.find(t => t.href === pathname)?.href ?? '/staff/portal/more'
  // TEAM-8 — the same number Home and the inbox give. It was added up from a copy kept on the phone, so it stayed behind, and read 0 on the inbox itself.
  const [fresh, setFresh] = useState(0)
  useEffect(() => onNew(setFresh), [])
  useEffect(() => {
    // Home says it with its own answer. Everywhere else, ask: on opening a page, and on coming back to the app.
    if (pathname !== '/staff/portal') void askNew()
    const back = () => { if (document.visibilityState === 'visible' && pathname !== '/staff/portal') void askNew() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [pathname])
  return (
    <nav className="staff-tabs" aria-label="Staff app" style={{
      position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 50, display: 'flex', background: 'rgba(255,255,255,.96)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
      borderTop: '1px solid ' + LINE, padding: '4px 6px calc(6px + env(safe-area-inset-bottom))',
    }}>
      {tabs.map(({ href, label, icon }) => {
        const active = here === href
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined} style={{ flex: 1, minHeight: 52, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, textDecoration: 'none', fontSize: 12, fontWeight: active ? 700 : 500, color: active ? DEEP : '#5d6e66' }}>
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.1 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[icon]}</svg>
              {icon === 'inbox' && fresh > 0 && <span data-testid="unread-count" data-count={fresh} aria-label={`${fresh} new`} style={{ position: 'absolute', top: -3, right: -7, minWidth: 16, height: 16, padding: '0 4px', borderRadius: 8, background: '#b3302f', color: '#fff', fontSize: 11, fontWeight: 700, lineHeight: '16px', textAlign: 'center' }}>{fresh > 9 ? '9+' : fresh}</span>}
            </span>
            {label}
          </Link>
        )
      })}
    </nav>
  )
}

export default function StaffShell({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [checking, setChecking] = useState(true)

  const isPublicPage = pathname === '/staff/login'
    || pathname === '/staff/accept-invite'
    || pathname === '/staff/reset-password'
  // TEAM-2 — the wall tablet runs on its own key, not on anybody's login, and has no tabs. The owner's set-up page has no staff tabs either.
  const isKiosk = pathname === '/staff/kiosk'
  const isBare = isKiosk || pathname === '/staff/setup' || pathname === '/staff/papers' || pathname === '/staff/team'

  useEffect(() => {
    // Lets the app open with no signal and send a clock tap made offline. It also shows notices when the venue can send them.
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/staff-sw.js', { scope: '/staff/' }).catch(() => undefined)
  }, [])

  useEffect(() => listenForInstall(), [])

  useEffect(() => {
    if (isPublicPage || isKiosk) { setChecking(false); return }
    if (!supabase) { router.replace('/staff/login'); return }
    supabase.auth.getSession().then((result: { data: { session: Session | null } }) => {
      const session = result.data.session
      if (!session) router.replace('/staff/login')
      else setChecking(false)
    })
  }, [isPublicPage, isKiosk, router])

  const handleSignOut = async () => {
    // TEAM-2 — what was kept for opening with no signal goes too (clearKept).
    await clearKept()
    if (supabase) await supabase.auth.signOut()
    router.replace('/staff/login')
  }
  // TEAM-8 S3 — switched off, or signed out everywhere from another phone. Only this phone's login is dropped here; the server has already refused it.
  const leave = async () => {
    await clearKept()
    try { if (supabase) await supabase.auth.signOut({ scope: 'local' }) } catch { /* already gone */ }
    router.replace('/staff/login')
  }
  useStillIn(!isPublicPage && !isKiosk && !checking, () => void leave())

  if (!isPublicPage && !isKiosk && checking) {
    return (
      <div className="min-h-screen flex items-center justify-center"
        style={{ background: '#f4f7f5' }}>
        <div className="w-5 h-5 rounded-full border-2 animate-spin"
          style={{ borderColor: '#7FB897', borderTopColor: 'transparent' }} />
      </div>
    )
  }

  if (isPublicPage) return <>{children}</>
  if (isBare) return <div className="min-h-screen" style={{ background: '#f4f7f5' }}><main className={isKiosk ? 'max-w-5xl mx-auto' : 'max-w-2xl mx-auto'} style={{ padding: 'calc(18px + env(safe-area-inset-top)) 16px calc(28px + env(safe-area-inset-bottom))' }}>{children}</main></div>

  return (
    <div className="min-h-screen" style={{ background: '#f4f7f5' }}>
      <main className="max-w-2xl mx-auto" style={{ paddingLeft: 16, paddingRight: 16, paddingTop: 'calc(20px + env(safe-area-inset-top))', paddingBottom: 110 }}>
        {pathname !== '/staff/portal' && <OfflineStrip />}
        {children}
        {pathname === '/staff/portal/more' && (
          <button onClick={handleSignOut} style={{ width: '100%', minHeight: 48, marginTop: 18, fontSize: 15, fontWeight: 600, color: '#5d6e66', background: 'none', border: '1px solid #cfd9d3', borderRadius: 13, cursor: 'pointer', fontFamily: 'inherit' }}>
            Sign out
          </button>
        )}
        {pathname === '/staff/portal/more' && <SignOutAll leave={() => void leave()} />}
      </main>
      <BottomNav />
    </div>
  )
}
