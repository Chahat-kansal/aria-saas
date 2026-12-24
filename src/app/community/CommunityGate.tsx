'use client'
import { loadJson } from '@/lib/ui/load-json'
import { useState, useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { opensForAnyone } from './open-pages'
import { PALETTE, BORDER, RADIUS, MAX_W, FONT_DISPLAY } from './theme'

// CX-ENTRY-1 — first-touch choice gate. A returning member (session cookie OR linked account) passes
// straight through to the feed; a brand-new visitor chooses anonymous vs account before entering.
// Both paths give FULL access — only data persistence differs (anonymous = device-only; account = synced).
//
// EXTERNAL-LINKS — a shop's own page, a post, a reel or a live show opens for anyone. They are what a poster, a QR code or
// a shared link leads to, and a person who wanted to see one shop met a sign-up screen for something they had never heard
// of. The choice comes when it means something: the first time they like, comment or message.
/** These create the guest's profile themselves, or keep nothing about a person. */
const FREE = /\/api\/community\/(session|account-link|follows|businesses\/[^/]+\/dismiss-banner)/

export function CommunityGate({ children }: { children: React.ReactNode }) {
  const path = usePathname() || ''
  const [status, setStatus] = useState<'checking' | 'member' | 'choose'>('checking')
  const [asking, setAsking] = useState(false)
  const waiting = useRef<Array<(go: boolean) => void>>([])
  const answer = (go: boolean) => { waiting.current.splice(0).forEach(f => f(go)); setAsking(false) }
  const [card, setCard] = useState<'none' | 'anon' | 'account'>('none')
  const [nickname, setNickname] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    loadJson<{ member?: unknown }>('/api/community/session', { what: 'your profile' })
      .then(d => { if (active) setStatus(d.member ? 'member' : 'choose') })
      // Fail-open: never trap a real member behind the gate on a transient check error.
      // Fail-open is for a dropped line only. An answer that says no is still an answer, as before.
      .catch(e => { if (active) setStatus([0, 408].includes((e as { status?: number }).status ?? 0) ? 'member' : 'choose') })
    return () => { active = false }
  }, [])

  // While someone is looking round as a guest, an action that needs a profile waits here, the choice is shown, and the same
  // action then goes through. One place, so no button on any of these pages has to know about it.
  const guest = status === 'choose' && opensForAnyone(path)
  useEffect(() => {
    if (!guest) return
    const real = window.fetch
    const held: typeof window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
      if (method === 'GET' || !url.includes('/api/community/') || FREE.test(url)) return real(input, init)
      const go = await new Promise<boolean>(res => { waiting.current.push(res); setAsking(true) })
      return go ? real(input, init) : new Response(JSON.stringify({ error: 'Choose how to join first.' }), { status: 401, headers: { 'Content-Type': 'application/json' } })
    }
    window.fetch = held
    return () => { if (window.fetch === held) window.fetch = real }
  }, [guest])
  useEffect(() => { if (status === 'member') answer(true) }, [status])

  async function startAnonymous() {
    if (busy) return
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/community/session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname: nickname.trim() || undefined }),
      })
      if (!res.ok) throw new Error('Could not start')
      setStatus('member')
    } catch { setError('Could not start — please try again.') }
    setBusy(false)
  }

  async function createAccount() {
    if (busy) return
    setBusy(true); setError('')
    try {
      const { data, error: e } = await supabase.auth.signUp({ email: email.trim(), password })
      if (e) { setError(e.message); setBusy(false); return }
      if (!data.user) { setError('Could not create account — please try again.'); setBusy(false); return }
      // Ensure a community member exists for this session, then link the account to it.
      await fetch('/api/community/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) }).catch(() => {})
      const link = await fetch('/api/community/account-link', { method: 'POST' }).then(r => r.json()).catch(() => null)
      if (!link?.ok) { setError('Account made — finishing setup failed. Try signing in.'); setBusy(false); return }
      setStatus('member')
    } catch { setError('Could not create account.') }
    setBusy(false)
  }

  async function signIn() {
    if (busy) return
    setBusy(true); setError('')
    try {
      const { data, error: e } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (e) { setError(e.message); setBusy(false); return }
      if (!data.user) { setError('Could not sign in.'); setBusy(false); return }
      // resolveOrLinkMember finds this account's member and sets the session cookie.
      const link = await fetch('/api/community/account-link', { method: 'POST' }).then(r => r.json()).catch(() => null)
      if (!link?.ok) { setError('Signed in, but no community profile found — try Create account.'); setBusy(false); return }
      setStatus('member')
    } catch { setError('Could not sign in.') }
    setBusy(false)
  }

  if (status === 'checking') {
    return (
      <div style={{ position: 'fixed', inset: 0, background: PALETTE.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300 }}>
        <span style={{ width: 44, height: 44, borderRadius: 14, background: PALETTE.accent, border: BORDER, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, fontWeight: 800, color: PALETTE.ink, letterSpacing: '-0.04em', animation: 'community-pop 320ms ease-out' }}>a.</span>
      </div>
    )
  }

  // The page keeps one place in the tree before, during and after the choice, so what was typed is not lost.
  const page = <div style={{ display: 'contents' }}>{children}</div>
  if (status === 'member' || (guest && !asking)) return <>{page}{null}</>

  // ── Choice screen ────────────────────────────────────────────────────────
  const input: React.CSSProperties = { width: '100%', padding: '12px 14px', background: PALETTE.surfaceAlt, border: BORDER, borderRadius: RADIUS.md, color: PALETTE.ink, fontSize: 16, outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit', marginBottom: 10 }
  return (<>
    {guest && page}
    <div role={guest ? 'dialog' : undefined} aria-modal={guest || undefined} style={{ ...(guest ? { position: 'fixed' as const, inset: 0, zIndex: 400, overflowY: 'auto' as const } : {}), minHeight: '100dvh', background: PALETTE.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 18px' }}>
      <main style={{ width: '100%', maxWidth: MAX_W }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <span style={{ width: 38, height: 38, borderRadius: 12, background: PALETTE.accent, border: BORDER, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17, fontWeight: 800, color: PALETTE.ink, letterSpacing: '-0.04em' }}>a.</span>
          <span style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.03em', color: PALETTE.ink }}>aria</span>
        </div>
        <h1 style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.15, margin: '0 0 8px', fontFamily: FONT_DISPLAY, color: PALETTE.ink }}>Welcome to Aria Community</h1>
        <p style={{ fontSize: 15, color: PALETTE.inkSoft, margin: '0 0 22px', lineHeight: 1.5 }}>Local shops, one feed. How do you want to start?</p>

        {/* CARD 1 — anonymous */}
        <section style={{ background: PALETTE.surface, border: BORDER, borderRadius: RADIUS.xl, padding: 18, marginBottom: 14 }}>
          <p style={{ fontSize: 16, fontWeight: 700, margin: 0, color: PALETTE.ink }}>Continue anonymously</p>
          <p style={{ fontSize: 13, color: PALETTE.inkSoft, margin: '6px 0 0', lineHeight: 1.5 }}>Pick a nickname. Follow shops, save offers, message businesses. Your follows stay on this device only.</p>
          {card === 'anon' ? (
            <div style={{ marginTop: 14 }}>
              <input value={nickname} onChange={e => { setNickname(e.target.value); setError('') }} placeholder="Nickname (optional)" maxLength={40} style={input} />
              <button onClick={startAnonymous} disabled={busy}
                style={{ width: '100%', padding: '13px', border: 'none', borderRadius: RADIUS.md, background: PALETTE.ink, color: PALETTE.surface, fontSize: 15, fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontFamily: 'inherit', minHeight: 46, opacity: busy ? 0.6 : 1 }}>
                {busy ? 'Starting…' : 'Start browsing'}
              </button>
            </div>
          ) : (
            <button onClick={() => { setCard('anon'); setError('') }}
              style={{ marginTop: 14, width: '100%', padding: '12px', border: BORDER, borderRadius: RADIUS.md, background: 'transparent', color: PALETTE.ink, fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', minHeight: 44 }}>
              Continue anonymously
            </button>
          )}
        </section>

        {/* CARD 2 — account (recommended) */}
        <section style={{ background: PALETTE.surface, border: `1.5px solid ${PALETTE.ink}`, borderRadius: RADIUS.xl, padding: 18, position: 'relative' }}>
          <span style={{ position: 'absolute', top: 14, right: 14, background: PALETTE.accent, color: PALETTE.ink, border: BORDER, fontSize: 11, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '3px 8px', borderRadius: RADIUS.pill }}>recommended</span>
          <p style={{ fontSize: 16, fontWeight: 700, margin: 0, color: PALETTE.ink }}>Create an account</p>
          <p style={{ fontSize: 13, color: PALETTE.inkSoft, margin: '6px 0 0', lineHeight: 1.5 }}>Email + password. Everything anonymous keeps, plus your follows &amp; saves sync across devices and come back every time you log in.</p>
          {card === 'account' ? (
            <div style={{ marginTop: 14 }}>
              <input value={email} onChange={e => { setEmail(e.target.value); setError('') }} placeholder="Email address" type="email" autoComplete="email" style={input} />
              <input value={password} onChange={e => { setPassword(e.target.value); setError('') }} placeholder="Password (min 8 chars)" type="password" autoComplete="current-password" style={input} />
              <button onClick={createAccount} disabled={busy || !email.trim() || !password}
                style={{ width: '100%', padding: '13px', border: 'none', borderRadius: RADIUS.md, background: PALETTE.accent, color: PALETTE.ink, fontSize: 15, fontWeight: 800, cursor: busy ? 'wait' : 'pointer', fontFamily: 'inherit', minHeight: 46, opacity: busy || !email.trim() || !password ? 0.6 : 1 }}>
                {busy ? 'Working…' : 'Create account'}
              </button>
              <button onClick={signIn} disabled={busy || !email.trim() || !password}
                style={{ width: '100%', marginTop: 8, padding: '10px', background: 'transparent', border: 'none', color: PALETTE.inkSoft, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                Already have an account? <span style={{ color: PALETTE.ink, fontWeight: 700, textDecoration: 'underline' }}>Sign in</span>
              </button>
            </div>
          ) : (
            <button onClick={() => { setCard('account'); setError('') }}
              style={{ marginTop: 14, width: '100%', padding: '13px', border: 'none', borderRadius: RADIUS.md, background: PALETTE.accent, color: PALETTE.ink, fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', minHeight: 46 }}>
              Create an account
            </button>
          )}
        </section>

        {guest && <button onClick={() => answer(false)} style={{ display: 'block', width: '100%', marginTop: 14, minHeight: 46, background: 'transparent', border: 'none', color: PALETTE.ink, fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Not now, keep looking</button>}

        {error && <p role="alert" style={{ fontSize: 13, color: PALETTE.live, margin: '14px 0 0', textAlign: 'center', fontWeight: 600 }}>{error}</p>}

        <p style={{ fontSize: 11, color: PALETTE.inkSoft, margin: '20px 0 0', textAlign: 'center', lineHeight: 1.6 }}>
          Either way, businesses never see your real identity. Anonymous data lives on this device; create an account to keep it forever.
        </p>
      </main>
    </div>
  </>)
}
