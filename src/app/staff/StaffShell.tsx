'use client'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { clearKept, SignOutAll, useStillIn } from '@/components/staff-app/StillIn'
import { listenForInstall, OfflineStrip } from '@/components/staff-app/Install'
import { askNew, onNew } from '@/components/staff-app/new-count'
import { tabSize } from '@/components/staff-app/tab-size'
import { Failed, fs, T } from '@/components/staff-app/ui'
import { useWords, WordsProvider } from '@/components/staff-app/words'
import type { Phrase } from '@/lib/staff/portal-words'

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
  const { w } = useWords()
  const tabs: Array<{ href: string; label: Phrase; icon: string }> = [
    { href: '/staff/portal', label: 'Home', icon: 'home' },
    { href: '/staff/portal/schedule', label: 'Shifts', icon: 'shifts' },
    { href: '/staff/portal/timesheets', label: 'Hours', icon: 'hours' },
    { href: '/staff/portal/wallet', label: 'Wallet', icon: 'wallet' },
    { href: '/staff/portal/messages', label: 'Inbox', icon: 'inbox' },
    { href: '/staff/portal/more', label: 'More', icon: 'more' },
  ]
  const here = pathname === '/staff/portal/chat' ? '/staff/portal/messages' : pathname.startsWith('/staff/payslip') ? '/staff/portal/wallet' : tabs.find(t => t.href === pathname)?.href ?? '/staff/portal/more'
  // TEAM-8 — the number the Inbox and Home give. Whoever reads it says it (new-count.ts).
  const [fresh, setFresh] = useState(0)
  const size = tabSize(tabs.map(t => w(t.label)))
  useEffect(() => onNew(setFresh), [])
  return (
    <nav className="staff-tabs" aria-label={w('Staff app')} style={{
      position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 50, display: 'flex', background: 'rgba(255,255,255,.96)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
      borderTop: '1px solid ' + T.line, padding: '4px 6px calc(6px + env(safe-area-inset-bottom))',
    }}>
      {tabs.map(({ href, label, icon }) => {
        const active = here === href
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined} aria-label={icon === 'inbox' && fresh > 0 ? `${w(label)}, ${w('{n} new', { n: fresh })}` : w(label)} style={{ flex: 1, minWidth: 0, minHeight: 52, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, textDecoration: 'none', fontSize: size, whiteSpace: 'nowrap', fontWeight: active ? 700 : 500, color: active ? T.deep : T.muted }}>
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.1 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[icon]}</svg>
              {icon === 'inbox' && fresh > 0 && <span data-testid="unread-count" data-count={fresh} aria-label={w('{n} new', { n: fresh })} style={{ position: 'absolute', top: -5, insetInlineEnd: -9, minWidth: 18, height: 18, boxSizing: 'border-box', padding: '0 4px', borderRadius: 9, background: T.red, color: '#fff', fontSize: 13, fontWeight: 700, lineHeight: '18px', textAlign: 'center' }}>{fresh > 9 ? '9+' : fresh}</span>}
            </span>
            {w(label)}
          </Link>
        )
      })}
    </nav>
  )
}

/** Home and the Inbox read the number themselves. Everywhere else it is asked for on opening a page and on coming back to the app; if that fails, it says so rather than showing none. */
function NewCount() {
  const pathname = usePathname() ?? '', { w } = useWords(), [missed, setMissed] = useState(false)
  const own = ['/staff/portal', '/staff/portal/messages', '/staff/portal/chat'].includes(pathname)
  const ask = useCallback(async () => setMissed(!(await askNew()) && navigator.onLine !== false), [])
  useEffect(() => {
    if (own) { setMissed(false); return }
    void ask()
    const back = () => { if (document.visibilityState === 'visible') void ask() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [own, pathname, ask])
  return missed ? <div style={{ marginTop: 18 }}><Failed what={w('How many new messages you have')} onTry={() => void ask()} /></div> : null
}

export default function StaffShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  // The owner's own pages under /staff and the wall tablet stay in English: they are not a staff member's phone.
  return ['/staff/setup', '/staff/papers', '/staff/team', '/staff/kiosk'].includes(pathname ?? '') ? <Shell>{children}</Shell> : <WordsProvider><Shell>{children}</Shell></WordsProvider>
}

function Shell({ children }: { children: ReactNode }) {
  const { w, waiting, lang } = useWords()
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
    await clearKept()   // again: an answer that was on its way when they pressed it may have been kept since
    router.replace('/staff/login')
  }
  // TEAM-8 S3 — switched off, or signed out everywhere from another phone. Only this phone's login is dropped here; the server has already refused it.
  const leave = async () => {
    await clearKept()
    try { if (supabase) await supabase.auth.signOut({ scope: 'local' }) } catch { /* already gone */ }
    await clearKept()
    router.replace('/staff/login')
  }
  useStillIn(!isPublicPage && !isKiosk && !checking, () => void leave())
  // TEAM-8 (bar 9) — once signed in, the worker keeps Home and Shifts for opening with no signal, whichever page was opened (public/staff-sw.js, "made ready").
  const signedIn = !checking && !isKiosk && !!pathname?.startsWith('/staff/portal')
  useEffect(() => {
    if (!signedIn || !('serviceWorker' in navigator)) return
    const ask = () => { if (document.visibilityState !== 'hidden') navigator.serviceWorker.ready.then(r => r.active?.postMessage({ type: 'staff-ready', lang })).catch(() => undefined) }
    ask(); document.addEventListener('visibilitychange', ask)
    return () => document.removeEventListener('visibilitychange', ask)
  }, [signedIn, lang])

  // A person who has chosen another language is never shown English first: the page waits for their words as it waits for their login.
  if (!isPublicPage && !isKiosk && (checking || waiting)) {
    return (
      <div className="min-h-screen flex items-center justify-center"
        style={{ background: T.bg, color: T.ink }}>
        <div className="w-5 h-5 rounded-full border-2 animate-spin"
          style={{ borderColor: '#7FB897', borderTopColor: 'transparent' }} />
      </div>
    )
  }

  if (isPublicPage) return <>{children}</>
  if (isBare) return <div className="min-h-screen" style={{ background: T.bg, color: T.ink }}><main className={isKiosk ? 'max-w-5xl mx-auto' : 'max-w-2xl mx-auto'} style={{ padding: 'calc(18px + env(safe-area-inset-top)) 16px calc(28px + env(safe-area-inset-bottom))' }}>{children}</main></div>

  // The staff app is light and the rest of the app is dark: words that name no colour take this one, never the dashboard's pale text.
  return (
    <div className="min-h-screen" style={{ background: T.bg, color: T.ink }}>
      <main className="max-w-2xl mx-auto" style={{ paddingLeft: 16, paddingRight: 16, paddingTop: 'calc(20px + env(safe-area-inset-top))', paddingBottom: 110 }}>
        {pathname !== '/staff/portal' && <OfflineStrip />}
        {children}
        <NewCount />
        {pathname === '/staff/portal/more' && (
          <button onClick={handleSignOut} style={{ width: '100%', minHeight: 48, marginTop: 18, fontSize: fs(15), fontWeight: 600, color: T.ink, background: 'none', border: '1px solid ' + T.rim, borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit' }}>
            {w('Sign out')}
          </button>
        )}
        {pathname === '/staff/portal/more' && <SignOutAll leave={() => void leave()} />}
      </main>
      <BottomNav />
    </div>
  )
}
