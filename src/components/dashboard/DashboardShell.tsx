'use client';
import PhoneTables from '@/components/ui/PhoneTables'
import { useState, useEffect, useRef } from 'react';
import { useBusinessContext } from '@/components/providers/BusinessProvider';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { AriaAwarenessBar } from '@/components/aria/AriaAwarenessBar';
import { AriaCommandBar, OPEN_COMMAND_EVENT } from '@/components/aria/AriaCommandBar';
import { showAriaBriefing } from '@/components/dashboard/DailyBriefingModal';
import { usePathname, useRouter } from 'next/navigation';
import TrialBanner from '@/components/dashboard/TrialBanner';
import { trialDaysRemaining } from '@/lib/plans/resolve-plan';
import { SchedulePDFButton } from '@/components/dashboard/SchedulePDFButton';
import HydrationBeacon from '@/components/HydrationBeacon';
import { KeyboardShortcuts } from '@/components/dashboard/KeyboardShortcuts';
import { applyMotionPref, readMotionPref, REDUCED_MOTION_CSS, FOCUS_RING_CSS } from '@/lib/ui/motion-pref';
import { scrollToHashWhenReady } from '@/lib/ui/hash-scroll';
import { useLook } from '@/lib/ui/look';
import { lookFont } from '@/lib/ui/look-font';
import { startPainting } from '@/lib/ui/look-paint';
import { NextBar, NextTabs } from '@/components/dashboard/next/NextBar';
import nextDynamic from 'next/dynamic';

// ARIA-LIVE-1 — Aria on the screen. Loaded after the page, on a computer only; the round button beside her is unchanged.
const Assistant = nextDynamic(() => import('@/components/aria-live/Assistant'), { ssr: false });

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const { business, loading, trialEndingSoon } = useBusinessContext();
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const look = useLook();
  const isAskAria = pathname?.startsWith('/dashboard/ask-aria') ?? false;
  // NEW LOOK — the theme sheet answers only to this mark on the page, and only while a dashboard page is open. Ask Aria brings its own colours, so there only the menu changes.
  useEffect(() => {
    if (look !== 'next') return;
    const root = document.documentElement;
    root.dataset.look = isAskAria && !pathname?.includes('/intelligence') ? 'next-ask' : 'next'; root.classList.add(lookFont.variable);
    const stop = root.dataset.look === 'next' ? startPainting() : undefined;
    return () => { stop?.(); delete root.dataset.look; root.classList.remove(lookFont.variable); };
  }, [look, isAskAria, pathname]);
  // PARITY-15A PHASE 3 — focus moves into the mobile nav when it opens and back to the button
  // that opened it when it closes; while closed, its off-screen links are out of the tab order.
  const mobileNavRef = useRef<HTMLDivElement>(null);
  const hamburgerRef = useRef<HTMLButtonElement>(null);
  const wasMobileOpen = useRef(false);

  // PARITY-15A PHASE 3 — the owner's "reduce motion" switch, restored on every load of the shell
  useEffect(() => { applyMotionPref(readMotionPref()); }, []);

  useEffect(() => {
    const panel = mobileNavRef.current;
    if (panel) {
      if (mobileOpen) panel.removeAttribute('inert');
      else panel.setAttribute('inert', '');
    }
    if (mobileOpen) {
      wasMobileOpen.current = true;
      setTimeout(() => panel?.querySelector<HTMLElement>('a[href], button')?.focus(), 60);
    } else if (wasMobileOpen.current) {
      wasMobileOpen.current = false;
      hamburgerRef.current?.focus();
    }
  }, [mobileOpen]);

  // FIX-MOBILE-2 — `#anchor` links (e.g. /dashboard/integrations#bank) land on their section once the
  // page's content has rendered; the browser's own jump fires before the section exists.
  useEffect(() => {
    if (loading || !business || typeof window === 'undefined' || !window.location.hash) return;
    void scrollToHashWhenReady(window.location.hash, {
      find: id => document.getElementById(id),
      schedule: (fn, ms) => window.setTimeout(fn, ms),
    });
  }, [pathname, loading, business]);

  // Close sidebar on escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileOpen(false); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  // Lock body scroll when sidebar open
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [mobileOpen]);

  if (loading) {
    return (
      <div className="flex h-screen bg-[#0f0f13] overflow-hidden">
        <div className="w-[220px] flex-shrink-0 bg-black h-screen animate-pulse hidden md:block" />
        <div className="flex-1 flex flex-col">
          <div className="h-12 bg-[#13131a] animate-pulse md:hidden" />
          <main className="flex-1 overflow-y-auto" />
        </div>
      </div>
    );
  }

  // A dropped connection (or a login with no business) used to draw nothing at all: a black page with no way out of it.
  if (!business) return (
    <div role="alert" className="flex h-screen bg-[#0f0f13]" style={{ alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center' }}>
      <div style={{ maxWidth: 340, color: '#E8EDE7' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Your business did not load</h1>
        <p style={{ fontSize: 15, lineHeight: 1.5, color: '#A8B5A8', margin: '8px 0 16px' }}>This is usually the connection. If it keeps happening, sign in again.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: '0 22px', borderRadius: 12, border: 'none', background: '#2D5240', color: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Try again</button>
        <a href="/login" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 48, padding: '0 16px', color: '#9AD0B2', fontSize: 15 }}>Sign in</a>
      </div>
    </div>
  );

  return (
    <div className="aria-shell flex h-screen bg-[#0f0f13] overflow-hidden">
      {/* PARITY-15A PHASE 3 — keyboard users can skip the sidebar */}
      <a href="#main-content" className="aria-skip">Skip to main content</a>
      {/* MONITOR-1 — fires only once the REAL dashboard shell (past the
          loading skeleton above, with a real business loaded) has mounted. */}
      <HydrationBeacon path="/dashboard" />
      {/* AN-B spell 4: reduced-motion fallback for spring sidebar */}
      <style dangerouslySetInnerHTML={{ __html: `
        @media (prefers-reduced-motion: reduce){
          .an-spring-sidebar{transition:transform 200ms ease!important}
        }
      ` + REDUCED_MOTION_CSS + FOCUS_RING_CSS }} />
      {/* Desktop sidebar — always visible */}
      <div className="hidden md:block flex-shrink-0">
        <Sidebar />
      </div>

      {/* Mobile sidebar — fixed overlay */}
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 md:hidden"
        style={{
          background: 'rgba(0,0,0,0.65)',
          opacity: mobileOpen ? 1 : 0,
          pointerEvents: mobileOpen ? 'auto' : 'none',
          transition: 'opacity 0.25s ease',
          backdropFilter: mobileOpen ? 'blur(2px)' : 'none',
        }}
        onClick={() => setMobileOpen(false)}
      />
      {/* Sidebar panel — AN-B spell 4 spring-sidebar: springy overshoot cubic-bezier */}
      <div
        ref={mobileNavRef}
        id="aria-mobile-nav"
        aria-hidden={!mobileOpen}
        className="an-spring-sidebar fixed left-0 top-0 bottom-0 z-50 md:hidden"
        style={{
          transform: mobileOpen ? 'translateX(0)' : 'translateX(-100%)',
          transition: 'transform 360ms cubic-bezier(.34,1.56,.64,1)',
          willChange: 'transform',
        }}
      >
        <Sidebar onNavigate={() => setMobileOpen(false)} />
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">

        {look === 'next' && !isAskAria && <NextBar onMenu={() => setMobileOpen(true)} menuOpen={mobileOpen} />}
        {/* Mobile top bar */}
        {look !== 'next' && !isAskAria && (
        <div
          className="md:hidden flex-shrink-0 flex items-center gap-2 px-3"
          style={{
            height: 52,
            background: '#13131a',
            borderBottom: '1px solid rgba(255,255,255,0.07)',
            position: 'sticky',
            top: 0,
            zIndex: 30,
          }}
        >
          {/* Hamburger */}
          <button
            ref={hamburgerRef}
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            aria-expanded={mobileOpen}
            aria-controls="aria-mobile-nav"
            className="flex items-center justify-center rounded-lg transition-colors"
            style={{ width: 44, height: 44, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)', flexShrink: 0 }}
          >
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} width={16} height={16} style={{ color: 'rgba(255,255,255,0.7)' }}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
            </svg>
          </button>

          {/* Logo */}
          <span className="text-white font-semibold tracking-tight text-base flex-1">
            aria<span style={{ color: '#1D9E75' }}>OS</span>
          </span>

          {/* PARITY-15A — search pages and past Ask threads; a phone has no ⌘K */}
          <button
            onClick={() => window.dispatchEvent(new Event(OPEN_COMMAND_EVENT))}
            aria-label="Search pages and past threads"
            className="flex items-center justify-center rounded-lg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7FB897]"
            style={{ width: 44, height: 44, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)', flexShrink: 0 }}
          >
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} width={16} height={16} style={{ color: 'rgba(255,255,255,0.7)' }} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-4.35-4.35M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15Z" />
            </svg>
          </button>

          {/* Briefing button */}
          <button
            onClick={() => showAriaBriefing()}
            aria-label="Daily briefing"
            className="flex items-center gap-1.5 rounded-lg transition-colors"
            style={{ padding: '6px 12px', minHeight: 44, background: 'rgba(29,158,117,0.1)', border: '1px solid rgba(29,158,117,0.25)', color: '#2FB98C', fontSize: 12, fontWeight: 600 }}
          >
            <span style={{ width: 14, height: 14, borderRadius: '50%', background: '#1D9E75', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ fontSize: 7, fontWeight: 700, color: '#fff' }}>A</span>
            </span>
            Briefing
          </button>
          <SchedulePDFButton compact />
        </div>
        )}

        {/* Desktop top bar */}
        {look !== 'next' && !isAskAria && (
        <div className="hidden md:flex items-center justify-end gap-2 px-4 py-2 flex-shrink-0"
          style={{ background: '#13131a', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
          <SchedulePDFButton />
          <button
            onClick={() => showAriaBriefing()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[rgba(255,255,255,0.6)] hover:text-white bg-[rgba(255,255,255,0.04)] hover:bg-[rgba(255,255,255,0.08)] border border-[rgba(255,255,255,0.08)] rounded-lg transition-colors"
          >
            <span className="w-3.5 h-3.5 rounded-full bg-[#1D9E75] flex items-center justify-center">
              <span className="text-[7px] font-bold text-white">A</span>
            </span>
            Briefing
          </button>
        </div>
        )}

        {!isAskAria && <AriaAwarenessBar />}
        {/* SS Part 4 — trial expiry nudge (self-hides unless within 3 days; never blocks) */}
        {trialEndingSoon && <TrialBanner daysLeft={trialDaysRemaining(business.trial_ends_at)} isExpired={false} />}
        <main id="main-content" tabIndex={-1} className={`flex-1 relative overscroll-contain ${isAskAria ? 'overflow-hidden' : 'overflow-y-auto'}`}>
          {children}
        </main>
        {look === 'next' && !isAskAria && <NextTabs onMenu={() => setMobileOpen(true)} hasTill={business.pos_enabled !== false} menuRef={hamburgerRef} menuOpen={mobileOpen} />}
        <AriaCommandBar />
        {!isAskAria && <PhoneTables />}
        {/* PARITY-15A PHASE 2 — `?` opens the shortcut sheet; the keys it lists are handled here */}
        <KeyboardShortcuts />
        {/* On Watch the shop she would stand on the shop's picture, where the owner taps. */}
        {!isAskAria && pathname !== '/dashboard/watch' && <Assistant businessId={business.id} where="dashboard" onOpen={route => router.push(route)} />}
      </div>
    </div>
  );
}
