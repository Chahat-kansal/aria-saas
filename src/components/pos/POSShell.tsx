'use client';
import { ShellTypeAsk } from '@/components/pos/BusinessTypeAsk';
import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { usePathname } from 'next/navigation';
import POSSidebar from './POSSidebar';
import POSErrorBoundary from './POSErrorBoundary';
import { supabase } from '@/lib/supabase';
import { BAKED_GLOWS } from '@/lib/anim/baked-glows.generated';
import { TourSpotlight } from '@/components/dashboard/TourSpotlight';

const POS_USER_KEY  = 'aria_pos_user';
const SESSION_TTL   = 12 * 3600 * 1000; // 12 hours
const BYPASS_PATHS  = ['/pos/display', '/pos/mobile'];

interface PosUser {
  id: string; name: string; role: string;
  permissions: Record<string, unknown>;
  loginAt?: number;
}

function makeInitials(name: string): string {
  return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
}

/* ── Teal orb ────────────────────────────────────────────────────── */
function Orb({ style }: { style: React.CSSProperties }) {
  return <div style={{ position: 'absolute', borderRadius: '50%', pointerEvents: 'none', ...style }} />;
}

/* ── LogoMark ────────────────────────────────────────────────────── */
function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
      <path d="M16 2L28 9v14L16 30 4 23V9z" fill="rgba(139,92,246,0.15)" stroke="#8B5CF6" strokeWidth="1.5"/>
      <path d="M16 8l7 4v8l-7 4-7-4V12z" fill="rgba(139,92,246,0.25)" stroke="#8B5CF6" strokeWidth="1"/>
      <circle cx="16" cy="16" r="2.5" fill="#8B5CF6"/>
    </svg>
  );
}

/* ── NUM PAD ─────────────────────────────────────────────────────── */
const PAD = ['1','2','3','4','5','6','7','8','9','','0','←'];

/* ── PIN Entry ───────────────────────────────────────────────────── */
function PINEntry({
  user, businessId, attempts, onVerify, onBack,
}: {
  user: PosUser; businessId: string; attempts: number;
  onVerify: (u: PosUser) => void; onBack: () => void;
}) {
  const [pin, setPin]         = useState('');
  const [error, setError]     = useState('');
  const [verifying, setVerifying] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [localAttempts, setLocalAttempts] = useState(attempts);

  const verify = useCallback(async (p: string) => {
    setVerifying(true);
    try {
      const res = await fetch('/api/pos/users/verify-pin', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_id: businessId, user_id: user.id, pin: p }),
      });
      const d = await res.json();
      if (d.valid && d.user) {
        onVerify(d.user);
      } else {
        const na = localAttempts + 1;
        setLocalAttempts(na);
        setPin('');
        setError(na >= 3 ? 'Too many attempts. Ask a manager.' : 'Incorrect PIN. Try again.');
        setShaking(true);
        setTimeout(() => setShaking(false), 400);
      }
    } catch {
      setPin(''); setError('Connection error.');
    }
    setVerifying(false);
  }, [businessId, user.id, onVerify, localAttempts]);

  function tap(k: string) {
    if (k === '←') { setPin(p => p.slice(0,-1)); setError(''); return; }
    if (pin.length >= 4 || localAttempts >= 3) return;
    const next = pin + k;
    setPin(next); setError('');
    if (next.length === 4) verify(next);
  }

  const initials = makeInitials(user.name);

  return (
    <div style={{ textAlign: 'center', width: '100%', maxWidth: 300 }}>
      {/* User info */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginBottom: 24 }}>
        <div style={{ width: 44, height: 44, borderRadius: '50%', background: 'rgba(139,92,246,0.12)', border: '2px solid rgba(139,92,246,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800, color: 'var(--violet)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif' }}>
          {initials}
        </div>
        <div style={{ textAlign: 'left' }}>
          <p style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif' }}>{user.name}</p>
          <p style={{ fontSize: 11, color: 'var(--text-tertiary)', textTransform: 'capitalize', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif' }}>{user.role}</p>
        </div>
      </div>

      <p style={{ fontSize: 13, color: 'var(--text-secondary)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', marginBottom: 20 }}>Enter your PIN</p>

      {/* PIN dots */}
      <div className={shaking ? 'shake' : ''} style={{ display: 'flex', justifyContent: 'center', gap: 16, marginBottom: 8 }}>
        {[0,1,2,3].map(i => (
          <div key={i} style={{ width: 14, height: 14, borderRadius: '50%', transition: 'all 150ms ease', background: pin.length > i ? 'var(--violet)' : 'transparent', border: '2px solid ' + (pin.length > i ? 'var(--violet)' : 'var(--border-strong)') }} />
        ))}
      </div>
      {error && <p style={{ fontSize: 12, color: 'var(--destructive)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', marginBottom: 12 }}>{error}</p>}
      {verifying && <p style={{ fontSize: 12, color: 'var(--violet)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', marginBottom: 12 }}>Verifying…</p>}
      {!error && !verifying && <div style={{ height: 24 }} />}

      {/* Number pad */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, marginBottom: 16 }}>
        {PAD.map((k, i) => (
          <button key={i}
            type="button"
            onClick={() => k && tap(k)}
            disabled={verifying || !k || localAttempts >= 3}
            style={{
              height: 56, borderRadius: 14, fontSize: 20, fontWeight: 700, cursor: k ? 'pointer' : 'default',
              fontFamily: k === '←' ? 'system-ui' : 'var(--font-mono)',
              background: k ? 'var(--bg-surface)' : 'transparent',
              border: k ? '1px solid var(--border-default)' : 'none',
              color: 'var(--text-primary)', opacity: (!k || localAttempts >= 3) ? 0.3 : 1,
              transition: 'all 100ms ease',
              WebkitTapHighlightColor: 'transparent',
              userSelect: 'none',
            }}
            onPointerDown={e => { if (k && localAttempts < 3) { const el = e.currentTarget; el.style.transform = 'translateY(2px) scale(0.95)'; el.style.background = 'var(--bg-hover)'; el.style.border = '1px solid var(--border-violet)'; }}}
            onPointerUp={e => { const el = e.currentTarget; el.style.transform = ''; el.style.background = k ? 'var(--bg-surface)' : 'transparent'; el.style.border = k ? '1px solid var(--border-default)' : 'none'; }}
            onPointerLeave={e => { const el = e.currentTarget; el.style.transform = ''; el.style.background = k ? 'var(--bg-surface)' : 'transparent'; el.style.border = k ? '1px solid var(--border-default)' : 'none'; }}
          >{k}</button>
        ))}
      </div>

      <button onClick={onBack} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: 'var(--text-tertiary)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif' }}>
        ← Choose different user
      </button>
    </div>
  );
}

/* ── User Select ─────────────────────────────────────────────────── */
function POSUserSelect({ businessId, businessName, onLogin }: {
  businessId: string; businessName: string;
  onLogin: (user: PosUser) => void;
}) {
  const [users,    setUsers]    = useState<PosUser[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [loadErr,  setLoadErr]  = useState(false);
  const [selected, setSelected] = useState<PosUser | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [outlets,  setOutlets]  = useState<Array<{ id: string; name: string; address: string | null; is_global: boolean }>>([]);
  const [showOutletPicker, setShowOutletPicker] = useState(false);
  const [pendingUser, setPendingUser] = useState<PosUser | null>(null);

  const loadUsers = useCallback(() => {
    if (!businessId) { setLoading(false); return; }
    setLoading(true);
    setLoadErr(false);
    fetch(`/api/pos/users?business_id=${businessId}`)
      .then(r => { if (!r.ok) throw new Error('Failed'); return r.json(); })
      .then(d => setUsers(d.users ?? []))
      .catch(() => setLoadErr(true))
      .finally(() => setLoading(false));
  }, [businessId]);

  useEffect(() => { loadUsers(); }, [loadUsers]);

  useEffect(() => {
    if (!businessId) return;
    fetch('/api/pos/outlets').then(r => r.json()).then(d => {
      const active = (d.outlets ?? []).filter((o: any) => o.is_active !== false && o.active !== false);
      setOutlets(active);
    }).catch(() => {});
  }, [businessId]);

  function bypassAsOwner() {
    const owner: PosUser = {
      id: 'owner', name: 'Owner', role: 'owner',
      permissions: { can_apply_discount: true, can_refund: true, max_discount_pct: 100, can_close_register: true, can_override_price: true },
      loginAt: Date.now(),
    };
    localStorage.setItem(POS_USER_KEY, JSON.stringify(owner));
    // Owner bypass clears any employee restriction cookie
    document.cookie = 'pos_emp=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    onLogin(owner);
  }

  function setEmpCookie(role: string) {
    const restricted = ['cashier', 'supervisor'].includes(role);
    if (restricted) {
      document.cookie = `pos_emp=${role}; path=/; SameSite=Lax; max-age=43200`;
    } else {
      document.cookie = 'pos_emp=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    }
  }

  function handleVerified(u: PosUser) {
    const withTime = { ...u, loginAt: Date.now() };
    localStorage.setItem(POS_USER_KEY, JSON.stringify(withTime));
    setEmpCookie(u.role);
    if (outlets.length > 1) {
      setPendingUser(withTime);
      setShowOutletPicker(true);
    } else {
      onLogin(withTime);
    }
  }

  function selectOutlet(outletId: string) {
    localStorage.setItem('aria-active-outlet', outletId);
    localStorage.setItem('pos_outlet_id', outletId);
    setShowOutletPicker(false);
    if (pendingUser) onLogin(pendingUser);
  }

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--bg-base)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 32, fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', position: 'relative', overflow: 'hidden' }}>
      <Orb style={{ ...BAKED_GLOWS.posShellViolet, top: '-150px', left: '-150px', animation: 'orb-breathe 4s ease-in-out infinite' }} />
      <Orb style={{ ...BAKED_GLOWS.posShellCyan, top: '40%', left: '40%', animation: 'orb-breathe 5s ease-in-out infinite 1s' }} />
      <Orb style={{ ...BAKED_GLOWS.posShellVioletSoft, bottom: '-120px', right: '-120px', animation: 'orb-breathe 6s ease-in-out infinite 2s' }} />

      <div style={{ width: '100%', maxWidth: 500, position: 'relative', zIndex: 1, background: 'var(--bg-elevated)', backdropFilter: 'blur(24px)', border: '1px solid rgba(139,92,246,0.2)', borderRadius: 24, padding: '40px 32px', boxShadow: '0 24px 64px rgba(0,0,0,0.6)', animation: 'scale-in 0.35s cubic-bezier(0.16,1,0.3,1)' }}>

        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}><LogoMark size={36} /></div>
          <p style={{ fontFamily: 'var(--font-display, Cormorant), Georgia, serif', fontStyle: 'italic', fontSize: 28, color: 'var(--violet)', lineHeight: 1, marginBottom: 6 }}>AriaPOS</p>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{businessName}</p>
        </div>

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
            <div style={{ width: 24, height: 24, borderRadius: '50%', border: '2px solid rgba(139,92,246,0.3)', borderTopColor: 'var(--violet)', animation: 'pos-processing 0.7s linear infinite' }} />
          </div>
        ) : showOutletPicker && pendingUser ? (
          <div style={{ textAlign: 'center' }}>
            <p style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', marginBottom: 4 }}>Which location today?</p>
            <p style={{ fontSize: 12, color: 'var(--text-tertiary)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', marginBottom: 24 }}>Hi {pendingUser.name} — select your outlet</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {outlets.map(o => (
                <button key={o.id} type="button" onClick={() => selectOutlet(o.id)}
                  style={{ padding: '16px 20px', borderRadius: 14, border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: 'pointer', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', textAlign: 'left', transition: 'all 150ms', WebkitTapHighlightColor: 'transparent' }}
                  onPointerDown={e => { const el = e.currentTarget; el.style.background = 'var(--bg-hover)'; el.style.border = '1px solid rgba(139,92,246,0.35)'; }}
                  onPointerUp={e => { const el = e.currentTarget; setTimeout(() => { el.style.background = 'var(--bg-surface)'; el.style.border = '1px solid var(--border-default)'; }, 120); }}
                  onPointerLeave={e => { const el = e.currentTarget; el.style.background = 'var(--bg-surface)'; el.style.border = '1px solid var(--border-default)'; }}>
                  <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>📍 {o.is_global ? 'Global' : o.name}</p>
                  {o.address && <p style={{ fontSize: 11, color: 'var(--text-tertiary)', margin: '3px 0 0' }}>{o.address}</p>}
                </button>
              ))}
            </div>
          </div>
        ) : selected ? (
          <PINEntry
            user={selected}
            businessId={businessId}
            attempts={attempts}
            onVerify={handleVerified}
            onBack={() => { setSelected(null); setAttempts(0); }}
          />
        ) : (
          <>
            <p style={{ fontFamily: 'var(--font-display, Cormorant), Georgia, serif', fontStyle: 'italic', fontSize: 18, color: 'var(--text-secondary)', textAlign: 'center', marginBottom: 20 }}>
              Who&apos;s working today?
            </p>

            {/* Error state — network/API failure */}
            {loadErr && (
              <div style={{ textAlign: 'center', padding: '20px 0 16px', marginBottom: 8 }}>
                <p style={{ fontSize: 13, color: 'var(--destructive)', marginBottom: 12 }}>
                  Couldn&apos;t load staff list — check your connection.
                </p>
                <button onClick={loadUsers}
                  style={{ padding: '9px 20px', borderRadius: 10, background: 'var(--bg-surface)', border: '1px solid var(--border-default)', color: 'var(--text-primary)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif' }}>
                  Retry
                </button>
              </div>
            )}

            {/* User grid — show even during/after load error if we have cached users */}
            {users.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: users.length <= 2 ? 'repeat(' + users.length + ',1fr)' : 'repeat(3,1fr)', gap: 10, marginBottom: 20 }}>
                {users.map(u => {
                  const initials = makeInitials(u.name);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setSelected(u)}
                      style={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-default)',
                        borderRadius: 16,
                        padding: '20px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 10,
                        cursor: 'pointer',
                        transition: 'all 150ms ease',
                        WebkitTapHighlightColor: 'transparent',
                      }}
                      onPointerDown={e => {
                        const el = e.currentTarget;
                        el.style.background = 'var(--bg-hover)';
                        el.style.border = '1px solid rgba(139,92,246,0.35)';
                        el.style.transform = 'scale(0.97)';
                      }}
                      onPointerUp={e => {
                        const el = e.currentTarget;
                        el.style.transform = '';
                        // click fires after pointerUp, keep highlight briefly
                        setTimeout(() => {
                          el.style.background = 'var(--bg-surface)';
                          el.style.border = '1px solid var(--border-default)';
                        }, 150);
                      }}
                      onPointerLeave={e => {
                        const el = e.currentTarget;
                        el.style.background = 'var(--bg-surface)';
                        el.style.border = '1px solid var(--border-default)';
                        el.style.transform = '';
                      }}
                    >
                      <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'rgba(139,92,246,0.1)', border: '2px solid rgba(139,92,246,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, fontWeight: 800, color: 'var(--violet)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', flexShrink: 0 }}>
                        {initials}
                      </div>
                      <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', textAlign: 'center', wordBreak: 'break-word' }}>{u.name}</p>
                      <span style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-tertiary)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif' }}>{u.role}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* No users + no error */}
            {users.length === 0 && !loadErr && (
              <div style={{ textAlign: 'center', padding: '20px 0 16px' }}>
                <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 4 }}>No staff set up yet</p>
                <p style={{ fontSize: 13, color: 'var(--text-tertiary)', marginBottom: 16 }}>Add cashiers in Settings, or continue as owner below.</p>
                <a href="/pos/settings/users" style={{ display: 'inline-block', padding: '10px 20px', borderRadius: 10, background: 'var(--violet)', color: '#fff', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>
                  Set up staff →
                </a>
              </div>
            )}

            {/* Always-visible owner bypass */}
            <div style={{ textAlign: 'center', paddingTop: users.length > 0 ? 0 : 8 }}>
              <button
                type="button"
                onClick={bypassAsOwner}
                style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: 'var(--text-tertiary)', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', padding: '8px 16px', WebkitTapHighlightColor: 'transparent' }}>
                Continue as owner (bypass PIN)
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ── POSShell ────────────────────────────────────────────────────── */
export default function POSShell({ children, businessId, businessName }: {
  children: React.ReactNode; businessId: string; businessName: string;
}) {
  const pathname = usePathname();
  const [posUser, setPosUser] = useState<PosUser | null>(null);
  const [ready,   setReady]   = useState(false);
  const [ariaOpen, setAriaOpen] = useState(false);
  const [trialDaysLeft, setTrialDaysLeft] = useState<number | null>(null);
  const [trialDismissed, setTrialDismissed] = useState(false);
  const [online, setOnline] = useState(true);
  const [justReconnected, setJustReconnected] = useState(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sidebarHint, setSidebarHint] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Mobile open-sidebar trigger from terminal hamburger
  useEffect(() => {
    const handler = () => setMobileSidebarOpen(true)
    window.addEventListener('pos-open-sidebar', handler)
    return () => window.removeEventListener('pos-open-sidebar', handler)
  }, [])

  // One-time sidebar hint on first load
  useEffect(() => {
    if (!localStorage.getItem('aria-sidebar-hint-shown')) {
      setSidebarHint(true);
      localStorage.setItem('aria-sidebar-hint-shown', '1');
      setTimeout(() => setSidebarHint(false), 6000);
    }
  }, []);

  useEffect(() => {
    const key = `aria_trial_banner_dismissed_${new Date().toISOString().split('T')[0]}`
    if (sessionStorage.getItem(key)) setTrialDismissed(true)
    fetch('/api/stripe').then(r => r.json()).then(d => {
      const sub = d.subscription
      if (sub?.status === 'trialing' && sub.trial_ends_at) {
        const days = Math.ceil((new Date(sub.trial_ends_at).getTime() - Date.now()) / 86400000)
        if (days <= 3) setTrialDaysLeft(days)
      }
    }).catch(() => {})
  }, [])

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true)
      setJustReconnected(true)
      reconnectTimerRef.current = setTimeout(() => setJustReconnected(false), 3000)
    }
    const handleOffline = () => { setOnline(false); setJustReconnected(false) }
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)
    }
  }, [])

  // Session expiry: refresh token automatically, redirect to login on sign-out
  useEffect(() => {
    if (!supabase) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event: string) => {
      if (event === 'SIGNED_OUT') {
        window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname)}`
      }
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    try {
      const stored = localStorage.getItem(POS_USER_KEY);
      if (stored) {
        const parsed: PosUser = JSON.parse(stored);
        const validTTL = !parsed.loginAt || (Date.now() - parsed.loginAt < SESSION_TTL);
        if (validTTL) setPosUser(parsed);
        else localStorage.removeItem(POS_USER_KEY);
      }
    } catch (e) { console.warn('[non-fatal]', e) }
    setReady(true);
  }, []);

  // Bypass for display page — no auth, no sidebar
  if (BYPASS_PATHS.includes(pathname)) return <>{children}</>;

  if (!ready) {
    return (
      <div style={{ minHeight: '100dvh', background: 'var(--bg-base)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: 24, height: 24, borderRadius: '50%', border: '2px solid rgba(139,92,246,0.3)', borderTopColor: 'var(--violet)', animation: 'pos-processing 0.7s linear infinite' }} />
      </div>
    );
  }

  if (!posUser) {
    return (
      <POSUserSelect
        businessId={businessId}
        businessName={businessName}
        onLogin={u => setPosUser(u)}
      />
    );
  }

  const userForSidebar = {
    name:     posUser.name ?? 'User',
    role:     posUser.role ?? 'cashier',
    initials: makeInitials(posUser.name ?? 'U'),
  };


  return (
    <div className="pos-shell" style={{ display: 'flex', height: '100dvh', overflow: 'hidden', background: 'var(--bg-base)' }}>
      {/* Mobile sidebar overlay */}
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 200 }}
        />
      )}

      {/* Sidebar — fixed overlay on mobile, static on desktop */}
      <div style={{
        position: typeof window !== 'undefined' && window.innerWidth < 768 ? 'fixed' : 'relative',
        top: 0, left: 0, bottom: 0,
        zIndex: 201, flexShrink: 0,
        transform: typeof window !== 'undefined' && window.innerWidth < 768 && !mobileSidebarOpen ? 'translateX(-100%)' : 'translateX(0)',
        transition: 'transform 0.25s ease',
      }}
      className="pos-sidebar-wrapper"
      >
        <POSSidebar
          businessName={businessName}
          posUser={userForSidebar}
          currentUser={userForSidebar}
          ariaOpen={ariaOpen}
          onAriaToggle={() => {
            setAriaOpen(v => !v);
            window.dispatchEvent(new CustomEvent('pos-aria-toggle'));
          }}
          onUserSwitch={() => {
            localStorage.removeItem(POS_USER_KEY);
            document.cookie = 'pos_emp=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
            setPosUser(null);
          }}
          onClose={() => setMobileSidebarOpen(false)}
        />
      </div>

      <main style={{ flex: 1, overflow: 'hidden', minWidth: 0, height: '100dvh', display: 'flex', flexDirection: 'column' }}>
        {/* Mobile top bar removed — terminal has its own topbar; other pages use sidebar nav */}
        {/* FIX-MOBILE-2 — …but on a phone the sidebar nav is off-screen and nothing opened it outside the
            terminal, so every other /pos page had no navigation at all. This bar shows only ≤767px
            (`.pos-mobile-topbar`, pos-design-system.css) and never on the terminal, which keeps its own. */}
        {!pathname?.startsWith('/pos/terminal') && (
          <div className="pos-mobile-topbar" style={{ alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: '1px solid var(--border-default, rgba(255,255,255,0.08))', background: 'var(--bg-surface)', flexShrink: 0, fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif' }}>
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open POS menu"
              aria-expanded={mobileSidebarOpen}
              style={{ width: 40, height: 40, borderRadius: 10, border: '1px solid var(--border-default, rgba(255,255,255,0.1))', background: 'transparent', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} width={18} height={18} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
              </svg>
            </button>
            <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{businessName}</span>
            <a href="/pos/terminal" style={{ fontSize: 12, fontWeight: 700, color: '#7FB897', textDecoration: 'none', padding: '8px 10px', borderRadius: 8, border: '1px solid rgba(127,184,151,0.3)', whiteSpace: 'nowrap' }}>Register</a>
            <a href="/dashboard" style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', textDecoration: 'none', padding: '8px 6px', whiteSpace: 'nowrap' }}>Dashboard</a>
          </div>
        )}
        {/* Offline indicator */}
        {!online && (
          <div style={{ background: 'rgba(248,113,113,0.15)', borderBottom: '1px solid rgba(248,113,113,0.3)', padding: '8px 18px', fontSize: 13, color: '#F87171', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', fontWeight: 600, flexShrink: 0 }}>
            ⚡ No internet connection — terminal still works, syncing when reconnected
          </div>
        )}
        {online && justReconnected && (
          <div style={{ background: 'rgba(52,211,153,0.12)', borderBottom: '1px solid rgba(52,211,153,0.3)', padding: '8px 18px', fontSize: 13, color: '#34D399', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', fontWeight: 600, flexShrink: 0 }}>
            ✓ Back online — syncing...
          </div>
        )}
        {trialDaysLeft !== null && !trialDismissed && (
          <div style={{ background: 'rgba(251,191,36,0.15)', borderBottom: '1px solid rgba(251,191,36,0.3)', padding: '8px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 13, color: '#FBBF24', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', flexShrink: 0 }}>
            <span style={{ fontWeight: 600 }}>
              Your free trial ends in {trialDaysLeft} day{trialDaysLeft !== 1 ? 's' : ''}.
              {' '}<a href="/pos/settings/billing" style={{ color: '#FBBF24', fontWeight: 700 }}>Choose a plan →</a>
            </span>
            <button onClick={() => {
              setTrialDismissed(true)
              sessionStorage.setItem(`aria_trial_banner_dismissed_${new Date().toISOString().split('T')[0]}`, '1')
            }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(251,191,36,0.6)', fontSize: 16, lineHeight: 1, padding: 0 }}>×</button>
          </div>
        )}
        {!pathname?.startsWith('/pos/terminal') && <ShellTypeAsk />}{/* POS-1: the till has its own */}
        <POSErrorBoundary><div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>{children}</div></POSErrorBoundary>
        <Suspense fallback={null}><TourSpotlight /></Suspense>
        {sidebarHint && (
          <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 200, background: 'var(--bg-elevated)', color: 'var(--text-secondary)', padding: '10px 18px', borderRadius: 10, fontSize: 12, boxShadow: 'var(--shadow-lg)', whiteSpace: 'nowrap', fontFamily: 'var(--font-ui, Inter), system-ui, sans-serif', animation: 'fade-up 400ms ease forwards' }}>
            Press <kbd style={{ background: 'var(--bg-base)', padding: '1px 5px', borderRadius: 4, fontSize: 10, color: 'var(--text-primary)' }}>⌘K</kbd> to search · Click <strong>◀</strong> to collapse the sidebar
          </div>
        )}
      </main>
    </div>
  );
}

