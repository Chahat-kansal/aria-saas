'use client'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { supabase } from '@/lib/supabase'

const DEEP  = '#2D5240'
const LINE  = '#e6ece8'

const ICON: Record<string, ReactNode> = {
  home: <><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v10h13V10" /></>,
  shifts: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  hours: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>,
  inbox: <><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="m4.5 7.5 7.5 6 7.5-6" /></>,
  more: <><circle cx="5.5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="18.5" cy="12" r="1.4" /></>,
}
// TEAM-1 — five tabs a thumb can hit. Leave, availability, training and certificates are one tap away under More.
function BottomNav() {
  const pathname = usePathname() ?? ''
  const tabs = [
    { href: '/staff/portal', label: 'Home', icon: 'home' },
    { href: '/staff/portal/schedule', label: 'Shifts', icon: 'shifts' },
    { href: '/staff/portal/timesheets', label: 'Hours', icon: 'hours' },
    { href: '/staff/portal/messages', label: 'Inbox', icon: 'inbox' },
    { href: '/staff/portal/more', label: 'More', icon: 'more' },
  ]
  const here = tabs.find(t => t.href === pathname)?.href ?? '/staff/portal/more'
  return (
    <nav className="staff-tabs" aria-label="Staff app" style={{
      position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 50, display: 'flex', background: 'rgba(255,255,255,.96)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
      borderTop: '1px solid ' + LINE, padding: '4px 6px calc(6px + env(safe-area-inset-bottom))',
    }}>
      {tabs.map(({ href, label, icon }) => {
        const active = here === href
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined} style={{ flex: 1, minHeight: 52, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, textDecoration: 'none', fontSize: 12, fontWeight: active ? 700 : 500, color: active ? DEEP : '#5d6e66' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.1 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[icon]}</svg>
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

  useEffect(() => {
    if (isPublicPage) { setChecking(false); return }
    if (!supabase) { router.replace('/staff/login'); return }
    supabase.auth.getSession().then((result: { data: { session: Session | null } }) => {
      const session = result.data.session
      if (!session) router.replace('/staff/login')
      else setChecking(false)
    })
  }, [isPublicPage, router])

  const handleSignOut = async () => {
    try { sessionStorage.removeItem('aria-staff-home') } catch { /* private mode */ }
    if (supabase) await supabase.auth.signOut()
    router.replace('/staff/login')
  }

  if (!isPublicPage && checking) {
    return (
      <div className="min-h-screen flex items-center justify-center"
        style={{ background: '#f4f7f5' }}>
        <div className="w-5 h-5 rounded-full border-2 animate-spin"
          style={{ borderColor: '#7FB897', borderTopColor: 'transparent' }} />
      </div>
    )
  }

  if (isPublicPage) return <>{children}</>

  return (
    <div className="min-h-screen" style={{ background: '#f4f7f5' }}>
      <main className="max-w-2xl mx-auto" style={{ paddingLeft: 16, paddingRight: 16, paddingTop: 'calc(20px + env(safe-area-inset-top))', paddingBottom: 110 }}>
        {children}
        {pathname === '/staff/portal/more' && (
          <button onClick={handleSignOut} style={{ width: '100%', minHeight: 48, marginTop: 18, fontSize: 15, fontWeight: 600, color: '#5d6e66', background: 'none', border: '1px solid #cfd9d3', borderRadius: 13, cursor: 'pointer', fontFamily: 'inherit' }}>
            Sign out
          </button>
        )}
      </main>
      <BottomNav />
    </div>
  )
}
