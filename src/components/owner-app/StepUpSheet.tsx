'use client'
import { useEffect, useState } from 'react'
import { INK, SUBTEXT, BORDER } from '@/app/owner/theme'
import { supabase } from '@/lib/supabase'
import { passkeyStepUpProof } from '@/lib/auth/passkey-client'

// OWNER-APP PH-1 — money decisions require step-up auth before approve. Re-enters the owner's
// real password, verified server-side via Supabase Auth's own signInWithPassword
// (api/owner/decisions/stepup) — a genuine re-auth, not a rubber stamp.
//
// AUTH-HARDEN-1 P3 — the same sheet, upgraded: it asks the route which methods this account may use
// (GET) and offers the strongest. Passkey → a fresh ceremony on a throwaway client; authenticator →
// a current 6-digit code verified on the owner's own session; password → unchanged, and only shown
// when the account has neither (the route refuses it otherwise).
type Method = 'passkey' | 'totp' | 'password'

export function StepUpSheet({ onCancel, onVerified, reason }: { onCancel: () => void; onVerified: (token: string) => void; reason?: string }) {
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [methods, setMethods] = useState<Method[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const res = await fetch('/api/owner/decisions/stepup', { method: 'GET' })
        const json = await res.json().catch(() => ({}))
        if (!alive) return
        // If the method list cannot be read, show the password form — the route still decides,
        // and answers 403 with the methods that will work.
        setMethods(res.ok && Array.isArray(json.methods) && json.methods.length ? json.methods as Method[] : ['password'])
      } catch {
        if (alive) setMethods(['password'])
      }
    })()
    return () => { alive = false }
  }, [])

  async function submit(body: Record<string, unknown>): Promise<boolean> {
    const res = await fetch('/api/owner/decisions/stepup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => ({}))
    if (res.status === 403 && Array.isArray(json.methods)) {
      setMethods(json.methods as Method[])
      setError('This account has a stronger sign-in method — use it below.')
      return false
    }
    if (!res.ok || !json.stepup_token) return false
    onVerified(json.stepup_token)
    return true
  }

  async function verifyPassword() {
    setBusy(true); setError(null)
    try {
      const ok = await submit({ password })
      if (!ok) { setError(e => e ?? 'Wrong password — try again'); setBusy(false) }
    } catch {
      setError('Network error — try again'); setBusy(false)
    }
  }

  async function verifyPasskey() {
    setBusy(true); setError(null)
    try {
      const proof = await passkeyStepUpProof()
      if (!proof.ok) { if (!proof.cancelled) setError(proof.message); setBusy(false); return }
      const ok = await submit({ method: 'passkey', access_token: proof.data.accessToken })
      if (!ok) { setError(e => e ?? 'That passkey is not on this account — try again'); setBusy(false) }
    } catch {
      setError('Network error — try again'); setBusy(false)
    }
  }

  async function verifyCode() {
    setBusy(true); setError(null)
    try {
      const { data, error: lfErr } = await supabase.auth.mfa.listFactors()
      if (lfErr) { setError('Could not load your authenticator — try again'); setBusy(false); return }
      const verified = (data?.totp ?? []).filter((f: { status: string }) => f.status === 'verified')
      let matched = false
      for (const f of verified) {
        const { error: vErr } = await supabase.auth.mfa.challengeAndVerify({ factorId: f.id, code })
        if (!vErr) { matched = true; break }
      }
      if (!matched) { setError('That code did not match — use the current one'); setCode(''); setBusy(false); return }
      const ok = await submit({ method: 'totp' })
      if (!ok) { setError(e => e ?? 'Could not confirm — try again'); setBusy(false) }
    } catch {
      setError('Network error — try again'); setBusy(false)
    }
  }

  const has = (m: Method) => !!methods?.includes(m)
  const btn = (primary: boolean, disabled: boolean) => ({
    flex: 1, padding: '14px 0', borderRadius: 999, border: primary ? 'none' : '1px solid ' + BORDER,
    background: primary ? INK : '#fff', color: primary ? '#fff' : INK, fontWeight: 600, fontSize: 15,
    cursor: 'pointer', opacity: disabled ? 0.6 : 1,
  } as const)

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'flex-end' }}>
      <div onClick={onCancel} style={{ position: 'absolute', inset: 0, background: 'rgba(10,10,10,0.55)' }} />
      <div style={{ position: 'relative', width: '100%', background: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 24 }}>
        <div style={{ width: 36, height: 4, borderRadius: 999, background: BORDER, margin: '0 auto 16px' }} />
        <div style={{ fontWeight: 700, fontSize: 18, color: INK }}>Confirm it&apos;s you</div>
        <div style={{ fontSize: 13, color: SUBTEXT, marginTop: 4 }}>{reason ?? (has('password') || !methods
          ? 'This decision moves money — re-enter your password to approve.'
          : 'This decision moves money — confirm with your passkey or authenticator to approve.')}</div>

        {!methods && <div style={{ fontSize: 13, color: SUBTEXT, marginTop: 16 }}>Loading…</div>}

        {has('passkey') && (
          <button disabled={busy} onClick={verifyPasskey} style={{ ...btn(true, busy), width: '100%', marginTop: 16 }}>
            Use passkey
          </button>
        )}

        {has('totp') && (
          <input
            inputMode="numeric" autoComplete="one-time-code" maxLength={6}
            value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
            placeholder="6-digit code from your authenticator" aria-label="Authenticator code"
            autoFocus={!has('passkey')}
            style={{ width: '100%', marginTop: 16, padding: '14px 16px', borderRadius: 12, border: '1px solid ' + BORDER, fontSize: 15, boxSizing: 'border-box' }}
          />
        )}

        {has('password') && (
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="Password"
            autoFocus
            style={{ width: '100%', marginTop: 16, padding: '14px 16px', borderRadius: 12, border: '1px solid ' + BORDER, fontSize: 15, boxSizing: 'border-box' }}
          />
        )}
        {error && <div style={{ marginTop: 10, fontSize: 13, color: '#b91c1c' }}>{error}</div>}

        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <button disabled={busy} onClick={onCancel} style={btn(false, false)}>
            Cancel
          </button>
          {has('totp') && (
            <button disabled={busy || code.length !== 6} onClick={verifyCode} style={btn(true, busy || code.length !== 6)}>
              Confirm
            </button>
          )}
          {has('password') && (
            <button disabled={busy || !password} onClick={verifyPassword} style={btn(true, busy || !password)}>
              Confirm
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
