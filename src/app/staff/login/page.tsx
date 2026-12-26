'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { Btn, Card, FIELD, fs, Label, Note, PageTop, T } from '@/components/staff-app/ui'

type Mode = 'login' | 'forgot' | 'forgot-sent'

export default function StaffLoginPage() {
  const [mode,     setMode]     = useState<Mode>('login')
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState('')
  const router = useRouter()

  // ── handleLogin — PRESERVED EXACTLY ─────────────────────────────────────
  const handleLogin = async () => {
    if (!email.trim() || !password || !supabase) return
    setLoading(true); setError('')
    const { error: err } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    }).catch(() => ({ error: { message: 'No connection. Check your signal and try again.' } }))
    setLoading(false)
    if (err) {
      const msg = err.message.toLowerCase()
      if (msg.includes('invalid login') || msg.includes('invalid credentials')) {
        setError('Incorrect email or password.')
      } else if (msg.includes('email not confirmed')) {
        setError('Email not confirmed. Check your inbox for the invite link.')
      } else {
        setError(err.message)
      }
      return
    }
    router.replace('/staff/portal')
  }

  // ── handleForgot — PRESERVED EXACTLY ────────────────────────────────────
  const handleForgot = async () => {
    if (!email.trim() || !supabase) return
    setLoading(true); setError('')
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.ariaos.site'
    // An address that is not registered is not said; a phone with no signal is.
    const sent = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${origin}/staff/reset-password`,
    }).then(() => true, () => false)
    setLoading(false)
    if (!sent) { setError('No connection. Check your signal and try again.'); return }
    setMode('forgot-sent')
  }

  // ── goLogin — PRESERVED EXACTLY ──────────────────────────────────────────
  const goLogin = () => { setMode('login'); setError('') }

  // TEAM-8 — in the staff app's own pieces: every box has its label, everything to press is 48px, and a <form> so the phone's own Go key and password manager work.
  const quiet: React.CSSProperties = { width: '100%', minHeight: 48, background: 'none', border: 'none', color: T.deep, fontSize: fs(15), fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
  return (
    <main style={{ minHeight: '100vh', background: T.bg, color: T.ink, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'calc(20px + env(safe-area-inset-top)) 16px calc(20px + env(safe-area-inset-bottom))' }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <p style={{ margin: '0 4px 14px', fontSize: fs(15), color: T.muted }}><b style={{ color: T.deep, fontSize: fs(18) }}>Aria</b> staff app</p>
        <Card style={{ padding: 20 }}>
          {mode === 'login' && (
            <form onSubmit={e => { e.preventDefault(); void handleLogin() }}>
              <PageTop title="Sign in" sub="Use the email and password from your invite." />
              <Label text="Email"><input type="email" name="email" autoComplete="username" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} style={FIELD} /></Label>
              <Label text="Password"><input type="password" name="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} style={FIELD} /></Label>
              {error && <Note>{error}</Note>}
              <Btn type="submit" disabled={loading || !email.trim() || !password} style={{ width: '100%', marginTop: 18 }}>{loading ? 'Signing in…' : 'Sign in'}</Btn>
              <button type="button" onClick={() => { setMode('forgot'); setError('') }} style={{ ...quiet, marginTop: 4 }}>Forgot your password?</button>
              <p style={{ margin: '8px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45, textAlign: 'center' }}>First time? You need an invite from your employer first.</p>
            </form>
          )}
          {mode === 'forgot' && (
            <form onSubmit={e => { e.preventDefault(); void handleForgot() }}>
              <PageTop title="Reset your password" sub="We send a link to your email." />
              <Label text="Work or personal email"><input type="email" name="email" autoComplete="username" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} style={FIELD} /></Label>
              {error && <Note>{error}</Note>}
              <Btn type="submit" disabled={loading || !email.trim()} style={{ width: '100%', marginTop: 18 }}>{loading ? 'Sending…' : 'Send the link'}</Btn>
              <button type="button" onClick={goLogin} style={{ ...quiet, marginTop: 4 }}>Back to sign in</button>
            </form>
          )}
          {mode === 'forgot-sent' && (
            <div role="status">
              <PageTop title="Check your email" />
              <p style={{ margin: 0, fontSize: fs(15), lineHeight: 1.5 }}>If <b style={{ overflowWrap: 'anywhere' }}>{email}</b> is registered, a reset link is on its way. Tap it to choose a new password.</p>
              <p style={{ margin: '10px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>The link lasts 1 hour. If you do not see it, look in your spam folder.</p>
              <button type="button" onClick={goLogin} style={{ ...quiet, marginTop: 10 }}>Back to sign in</button>
            </div>
          )}
        </Card>
      </div>
    </main>
  )
}
