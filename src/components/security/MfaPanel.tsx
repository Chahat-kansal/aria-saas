'use client'
// FIX-SWEEP-B — moved to the app dark palette; old light colours are listed in src/app/profile/page.tsx.
// AUTH-HARDEN-1 P1 — authenticator-app (TOTP) sign-in protection, on /profile → Security.
//
// Optional for owners. Uses only the documented Supabase MFA calls (read live 19 Dec 2026,
// supabase.com/docs/guides/auth/auth-mfa/totp + /auth-mfa): mfa.enroll({ factorType: 'totp' })
// returns totp.qr_code (an image src) and totp.secret; mfa.challenge + mfa.verify turns the factor
// 'verified'; mfa.unenroll removes one. Supabase only lets an aal2 session unenroll a verified
// factor — so removing one here first asks for a current code, which also makes it a step-up.
//
// RECOVERY, NOT SMS-ONLY: Supabase MFA has no recovery codes (not in its docs). The recovery path is
// (1) a BACKUP authenticator — a second app/device enrolled here — and (2) a passkey (P2).
// SMS is never offered as a factor at all.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

interface Factor { id: string; friendly_name?: string | null; status: string; created_at?: string }

const ROW = 'px-5 py-4 border-b border-[rgba(255,255,255,.06)]'
const BTN = 'px-3 py-1.5 text-xs font-medium rounded-lg border border-[rgba(255,255,255,.1)] text-[var(--text-secondary,rgba(255,255,255,.6))] hover:bg-[rgba(255,255,255,.06)] transition-colors disabled:opacity-50'
const INPUT = 'w-full bg-[rgba(255,255,255,.05)] border border-[rgba(255,255,255,.1)] rounded-lg px-3 py-2.5 text-sm text-[var(--text-primary,#e8ede7)] focus:outline-none focus:border-[#2D5240]'

async function recordChange() {
  // Best effort: the change itself already happened at Supabase; the log line must not block it.
  try { await fetch('/api/account/security/mfa-changed', { method: 'POST' }) } catch { /* logged server-side when reachable */ }
}

export default function MfaPanel() {
  const [factors, setFactors] = useState<Factor[]>([])
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [enrolling, setEnrolling] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [removing, setRemoving] = useState<Factor | null>(null)
  const [removeCode, setRemoveCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.auth.mfa.listFactors()
    if (error) { setLoadErr('Could not load your authenticators.'); return }
    setLoadErr(null)
    setFactors(((data?.totp ?? []) as Factor[]).filter(f => f.status === 'verified'))
  }, [])

  useEffect(() => { void load() }, [load])

  async function startEnrol() {
    setBusy(true); setMsg(null)
    // An abandoned earlier attempt leaves an UNVERIFIED factor behind; clear those first so the
    // new one is the only pending one (an unverified factor never protects or blocks anything).
    const { data: all, error: listErr } = await supabase.auth.mfa.listFactors()
    if (listErr) { setBusy(false); setMsg({ ok: false, text: 'Could not load your authenticators — try again.' }); return }
    for (const f of ((all?.all ?? []) as Factor[]).filter(x => x.status !== 'verified')) {
      const { error: unErr } = await supabase.auth.mfa.unenroll({ factorId: f.id })
      if (unErr) { setBusy(false); setMsg({ ok: false, text: 'Could not clear an unfinished setup — try again.' }); return }
    }
    const label = factors.length === 0 ? 'Authenticator app' : `Backup authenticator ${factors.length + 1}`
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `${label} · ${new Date().toISOString().slice(0, 10)}`,
      issuer: 'Aria',
    })
    setBusy(false)
    if (error || !data) {
      setMsg({ ok: false, text: error?.message?.includes('aal2')
        ? 'Confirm your current authenticator code first (sign out and back in), then add another.'
        : 'Could not start setup. Authenticator sign-in may not be switched on for Aria yet.' })
      return
    }
    setEnrolling({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
    setCode('')
  }

  async function finishEnrol() {
    if (!enrolling) return
    if (!/^\d{6}$/.test(code)) { setMsg({ ok: false, text: 'Enter the 6-digit code from the app.' }); return }
    setBusy(true); setMsg(null)
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrolling.id, code })
    setBusy(false)
    if (error) { setMsg({ ok: false, text: 'That code did not match. Check the phone clock is set automatically and try the current code.' }); return }
    setEnrolling(null); setCode('')
    setMsg({ ok: true, text: 'Authenticator on. Next sign-in will ask for a code from it.' })
    await recordChange()
    await load()
  }

  async function cancelEnrol() {
    if (enrolling) {
      // An unverified factor protects nothing; if this fails, startEnrol clears it next time.
      const { error: cErr } = await supabase.auth.mfa.unenroll({ factorId: enrolling.id })
      if (cErr) console.warn('[MfaPanel] could not clear unfinished setup', cErr.message)
    }
    setEnrolling(null); setCode('')
  }

  async function confirmRemove() {
    if (!removing) return
    if (!/^\d{6}$/.test(removeCode)) { setMsg({ ok: false, text: 'Enter a current code from any of your authenticators.' }); return }
    setBusy(true); setMsg(null)
    // Prove possession NOW, with whichever authenticator the owner still has. Try each verified
    // factor: the owner may be removing the one they lost, using the backup.
    let proven = false
    for (const f of factors) {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: f.id, code: removeCode })
      if (!error) { proven = true; break }
    }
    if (!proven) { setBusy(false); setMsg({ ok: false, text: 'That code did not match any of your authenticators.' }); return }
    const { error } = await supabase.auth.mfa.unenroll({ factorId: removing.id })
    if (error) { setBusy(false); setMsg({ ok: false, text: 'Could not remove it — try again.' }); return }
    // The docs: the session stays aal2 until refreshed — refresh now so the level matches reality.
    const { error: refErr } = await supabase.auth.refreshSession()
    if (refErr) console.warn('[MfaPanel] session refresh after removal failed; level updates on next refresh', refErr.message)
    setBusy(false); setRemoving(null); setRemoveCode('')
    setMsg({ ok: true, text: 'Authenticator removed.' })
    await recordChange()
    await load()
  }

  const on = factors.length > 0

  return (
    <div className={ROW}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-[var(--text-primary,#e8ede7)]">Authenticator app {on ? <span className="ml-1 text-[11px] font-semibold text-emerald-400">ON</span> : <span className="ml-1 text-[11px] font-semibold text-[var(--text-tertiary,rgba(255,255,255,.4))]">OFF</span>}</p>
          <p className="text-xs text-[var(--text-tertiary,rgba(255,255,255,.4))] mt-0.5">
            {on ? 'Signing in needs your password and a 6-digit code from your phone.'
                : 'Optional. Stops someone who steals your password from getting in.'}
          </p>
        </div>
        {!enrolling && (
          <button onClick={startEnrol} disabled={busy} className={BTN}>{on ? 'Add backup' : 'Turn on'}</button>
        )}
      </div>

      {loadErr && <p className="text-xs text-red-500 mt-2">{loadErr}</p>}

      {factors.length > 0 && (
        <ul className="mt-3 space-y-2">
          {factors.map(f => (
            <li key={f.id} className="flex items-center justify-between text-xs text-[var(--text-secondary,rgba(255,255,255,.6))]">
              <span>{f.friendly_name || 'Authenticator app'}</span>
              <button onClick={() => { setRemoving(f); setRemoveCode(''); setMsg(null) }} disabled={busy}
                className="text-red-500 hover:text-red-600 disabled:opacity-50">Remove</button>
            </li>
          ))}
        </ul>
      )}

      {factors.length === 1 && !enrolling && (
        <p className="text-[11px] text-[var(--text-tertiary,rgba(255,255,255,.4))] mt-2">
          Add a backup authenticator (a second phone, or a password manager) so losing one phone never locks you out.
        </p>
      )}

      {enrolling && (
        <div className="mt-4 space-y-3">
          <p className="text-xs text-[var(--text-secondary,rgba(255,255,255,.6))]">1. In Google Authenticator, Microsoft Authenticator or your password manager, scan this code.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enrolling.qr} alt="QR code to add Aria to your authenticator app" className="w-44 h-44 border border-[rgba(255,255,255,.08)] rounded-lg bg-white" />
          <p className="text-[11px] text-[var(--text-tertiary,rgba(255,255,255,.4))] break-all">Can&apos;t scan? Enter this key: <span className="font-mono">{enrolling.secret}</span></p>
          <p className="text-xs text-[var(--text-secondary,rgba(255,255,255,.6))]">2. Type the 6-digit code it shows.</p>
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" className={INPUT} aria-label="6-digit code" />
          <div className="flex gap-2">
            <button onClick={finishEnrol} disabled={busy || code.length !== 6}
              className="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style={{ background: '#2D5240' }}>
              {busy ? 'Checking…' : 'Turn on'}
            </button>
            <button onClick={cancelEnrol} disabled={busy} className={BTN}>Cancel</button>
          </div>
        </div>
      )}

      {removing && (
        <div className="mt-4 space-y-3">
          <p className="text-xs text-[var(--text-secondary,rgba(255,255,255,.6))]">
            To remove <strong>{removing.friendly_name || 'this authenticator'}</strong>, enter a current code from any of your authenticators.
            {factors.length === 1 && ' This is your only one — your account will be back to password-only.'}
          </p>
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={removeCode}
            onChange={e => setRemoveCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" className={INPUT} aria-label="Current 6-digit code" />
          <div className="flex gap-2">
            <button onClick={confirmRemove} disabled={busy || removeCode.length !== 6}
              className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-red-500 disabled:opacity-50">{busy ? 'Checking…' : 'Remove'}</button>
            <button onClick={() => setRemoving(null)} disabled={busy} className={BTN}>Cancel</button>
          </div>
        </div>
      )}

      {msg && <p className={`text-xs mt-3 ${msg.ok ? 'text-emerald-400' : 'text-red-500'}`}>{msg.text}</p>}
    </div>
  )
}
