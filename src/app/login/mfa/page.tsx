'use client'
// AUTH-HARDEN-1 P1 — the second sign-in step for owners who turned on an authenticator app.
// The middleware sends an aal1 session here (redirectTo preserved). Uses only documented Supabase
// MFA calls (read live 19 Dec 2026, supabase.com/docs/guides/auth/auth-mfa/totp):
// mfa.listFactors → mfa.challengeAndVerify; on success the client refreshes the session to aal2.
import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { safeRedirectPath } from '@/lib/auth/strong-auth'
import { passkeysSupported, signInWithPasskey } from '@/lib/auth/passkey-client'

interface TotpFactor { id: string; friendly_name?: string | null; status: string }

const BG = '#0c0f0d'
const GREEN = '#2D5240'
const SAGE = '#7FB897'

function MfaChallenge() {
  const router = useRouter()
  const params = useSearchParams()
  const target = safeRedirectPath(params.get('redirectTo'))
  const [factors, setFactors] = useState<TotpFactor[]>([])
  const [factorId, setFactorId] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pkOk, setPkOk] = useState(false)
  useEffect(() => { setPkOk(passkeysSupported()) }, [])

  useEffect(() => {
    let alive = true
    ;(async () => {
      if (!supabase) { setError('Configuration error — please contact support.'); setLoading(false); return }
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.replace('/login'); return }
      const { data, error: lfErr } = await supabase.auth.mfa.listFactors()
      if (!alive) return
      if (lfErr) { setError('Could not load your sign-in methods. Refresh to try again.'); setLoading(false); return }
      const verified = (data?.totp ?? []).filter((f: TotpFactor) => f.status === 'verified')
      if (verified.length === 0) { router.replace(target); return }
      const { data: aal, error: aalErr } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (!aalErr && aal?.currentLevel === 'aal2') { router.replace(target); return }
      setFactors(verified)
      setFactorId(verified[0].id)
      setLoading(false)
    })()
    return () => { alive = false }
  }, [router, target])

  async function verify() {
    if (!/^\d{6}$/.test(code.trim())) { setError('Enter the 6-digit code from your authenticator app.'); return }
    setBusy(true); setError(null)
    const { error: vErr } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
    if (vErr) {
      setError('That code did not work. Codes change every 30 seconds — try the current one.')
      setBusy(false); setCode('')
      return
    }
    router.replace(target)
    router.refresh()
  }

  // AUTH-HARDEN-1 P2 — a passkey sign-in replaces this half-finished session with a passkey
  // session, which the middleware accepts (stronger than password + code).
  async function passkeyInstead() {
    setBusy(true); setError(null)
    const r = await signInWithPasskey()
    if (!r.ok) { if (!r.cancelled) setError(r.message); setBusy(false); return }
    router.replace(target)
    router.refresh()
  }

  async function signOut() {
    setBusy(true)
    localStorage.removeItem('aria_active_business_id')
    const { error: soErr } = await supabase.auth.signOut({ scope: 'local' })
    if (soErr) { setError('Could not sign out — try again.'); setBusy(false); return }
    router.replace('/login')
  }

  return (
    <div style={{ minHeight: '100vh', background: BG, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ width: '100%', maxWidth: 400, background: '#fff', borderRadius: 20, padding: 28 }}>
        <div style={{ fontFamily: 'var(--font-fraunces, Fraunces), serif', fontStyle: 'italic', fontSize: 24, color: GREEN }}>One more step</div>
        <p style={{ fontSize: 14, color: '#4b5563', marginTop: 8, lineHeight: 1.5 }}>
          You turned on an authenticator app for this account. Enter the 6-digit code it shows for Aria.
        </p>

        {loading ? (
          <p style={{ fontSize: 13, color: '#9ca3af', marginTop: 20 }}>Loading…</p>
        ) : (
          <form onSubmit={e => { e.preventDefault(); void verify() }}>
            {factors.length > 1 && (
              <select value={factorId} onChange={e => setFactorId(e.target.value)}
                aria-label="Authenticator"
                style={{ width: '100%', marginTop: 16, padding: '10px 12px', borderRadius: 10, border: '1px solid #e5e7eb', fontSize: 14 }}>
                {factors.map(f => <option key={f.id} value={f.id}>{f.friendly_name || 'Authenticator app'}</option>)}
              </select>
            )}
            <input
              inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} autoFocus
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="123456" aria-label="6-digit code"
              style={{ width: '100%', marginTop: 16, padding: '14px 16px', borderRadius: 12, border: '1px solid #e5e7eb', fontSize: 22, letterSpacing: 6, textAlign: 'center', boxSizing: 'border-box' }}
            />
            {error && <div role="alert" style={{ marginTop: 10, fontSize: 13, color: '#b91c1c' }}>{error}</div>}
            <button type="submit" disabled={busy || code.length !== 6}
              style={{ width: '100%', marginTop: 16, padding: '14px 0', borderRadius: 999, border: 'none', background: GREEN, color: '#fff', fontWeight: 600, fontSize: 15, cursor: 'pointer', opacity: busy || code.length !== 6 ? 0.6 : 1 }}>
              {busy ? 'Checking…' : 'Continue'}
            </button>
          </form>
        )}

        {pkOk && !loading && (
          <button onClick={passkeyInstead} disabled={busy}
            style={{ width: '100%', marginTop: 10, padding: '12px 0', borderRadius: 999, border: '1px solid #e5e7eb', background: '#fff', color: GREEN, fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>
            Use a passkey instead
          </button>
        )}
        <p style={{ fontSize: 12, color: '#6b7280', marginTop: 18, lineHeight: 1.5 }}>
          Lost the phone with your authenticator? Use a backup authenticator or a passkey if you added one. If you have
          no other way in, contact Aria support from the email address on this account — we verify it is
          you before removing the authenticator. We never ask for this code by phone, text or email.
        </p>
        <button onClick={signOut} disabled={busy}
          style={{ marginTop: 10, background: 'none', border: 'none', color: SAGE, fontSize: 13, cursor: 'pointer', padding: 0 }}>
          Sign out
        </button>
      </div>
    </div>
  )
}

export default function LoginMfaPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', background: BG }} />}>
      <MfaChallenge />
    </Suspense>
  )
}
