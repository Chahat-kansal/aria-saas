'use client'
// FIX-SWEEP-B — moved to the app dark palette; old light colours are listed in src/app/profile/page.tsx.
// AUTH-HARDEN-1 P2 — passkeys on /profile → Security. A passkey is the one sign-in a phishing page
// cannot steal: it only works on ariaos.site, so a look-alike site gets nothing to replay.
// Add: auth.registerPasskey() (needs this signed-in session). Remove: server route + fresh step-up.
import { useCallback, useEffect, useState } from 'react'
import { StepUpSheet } from '@/components/owner-app/StepUpSheet'
import { listMyPasskeys, passkeysSupported, registerPasskey } from '@/lib/auth/passkey-client'
import { STEPUP_HEADER } from '@/lib/auth/step-up-header'

interface Pk { id: string; friendly_name?: string | null; created_at?: string; last_used_at?: string | null }

const BTN = 'px-3 py-1.5 text-xs font-medium rounded-lg border border-[rgba(255,255,255,.1)] text-[var(--text-secondary,rgba(255,255,255,.6))] hover:bg-[rgba(255,255,255,.06)] transition-colors disabled:opacity-50'

function fmt(d?: string | null): string {
  if (!d) return 'never'
  const t = new Date(d)
  return Number.isNaN(t.getTime()) ? 'unknown' : t.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function PasskeyPanel() {
  const [supported, setSupported] = useState(true)
  const [items, setItems] = useState<Pk[]>([])
  const [unavailable, setUnavailable] = useState<string | null>(null)
  // FIX-SWEEP-B — passkeys are built (AUTH-HARDEN-1) but need the Supabase project setting. While it is off,
  // the panel used to show "OFF" beside a disabled "Add passkey" button — a button that could never work.
  // Now: an honest "available once switched on" state with no button. Any other failure keeps its message and
  // offers a real Try again.
  const [disabledForAria, setDisabledForAria] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pendingRemove, setPendingRemove] = useState<Pk | null>(null)
  const [stepUpOpen, setStepUpOpen] = useState(false)

  const load = useCallback(async () => {
    const r = await listMyPasskeys()
    setLoaded(true)
    if (!r.ok) { setDisabledForAria(r.code === 'passkey_disabled'); setUnavailable(r.message); return }
    setDisabledForAria(false)
    setUnavailable(null)
    setItems(r.data)
  }, [])

  useEffect(() => { setSupported(passkeysSupported()); void load() }, [load])

  async function add() {
    setBusy(true); setMsg(null)
    const r = await registerPasskey()
    if (!r.ok) {
      setBusy(false)
      if (r.code === 'passkey_disabled') { setDisabledForAria(true); setUnavailable(r.message); return }
      if (!r.cancelled) setMsg({ ok: false, text: r.message })
      return
    }
    try { await fetch('/api/account/security/passkeys', { method: 'POST' }) } catch { /* the passkey exists either way */ }
    setBusy(false)
    setMsg({ ok: true, text: 'Passkey added. Next time, choose "Sign in with a passkey".' })
    await load()
  }

  async function remove(pk: Pk, token: string | null) {
    setBusy(true); setMsg(null)
    const headers: Record<string, string> = {}
    if (token) headers[STEPUP_HEADER] = token
    const res = await fetch(`/api/account/security/passkeys?id=${encodeURIComponent(pk.id)}`, { method: 'DELETE', headers })
    setBusy(false)
    if (res.status === 428) { setPendingRemove(pk); setStepUpOpen(true); return }
    if (!res.ok) { setMsg({ ok: false, text: 'Could not remove that passkey — try again.' }); return }
    setPendingRemove(null)
    setMsg({ ok: true, text: 'Passkey removed. It can no longer sign in to Aria.' })
    await load()
  }

  return (
    <div className="px-5 py-4 border-b border-[rgba(255,255,255,.06)]">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-[var(--text-primary,#e8ede7)]">Passkeys {disabledForAria
            ? <span className="ml-1 text-[11px] font-semibold text-amber-400">NOT AVAILABLE YET</span>
            : items.length > 0
            ? <span className="ml-1 text-[11px] font-semibold text-emerald-400">{items.length} ON</span>
            : <span className="ml-1 text-[11px] font-semibold text-[var(--text-tertiary,rgba(255,255,255,.4))]">OFF</span>}</p>
          <p className="text-xs text-[var(--text-tertiary,rgba(255,255,255,.4))] mt-0.5">
            Sign in with Face ID, fingerprint or your phone — no password to steal. Works only on ariaos.site.
          </p>
        </div>
        {loaded && supported && !unavailable && (
          <button onClick={add} disabled={busy} className={BTN}>Add passkey</button>
        )}
        {loaded && unavailable && !disabledForAria && (
          <button onClick={() => { void load() }} disabled={busy} className={BTN}>Try again</button>
        )}
      </div>

      {!supported && <p className="text-xs text-[var(--text-tertiary,rgba(255,255,255,.4))] mt-2">This browser cannot make passkeys. Try Safari, Chrome or Edge on an up-to-date device.</p>}
      {disabledForAria ? (
        <p className="text-xs text-[var(--text-tertiary,rgba(255,255,255,.4))] mt-2">
          Passkey sign-in is built into Aria and will be available here once it is switched on for Aria. Until then, turn on an
          authenticator app below, so a stolen password alone cannot get into your account.
        </p>
      ) : unavailable && <p className="text-xs text-[var(--text-tertiary,rgba(255,255,255,.4))] mt-2">{unavailable}</p>}

      {items.length > 0 && (
        <ul className="mt-3 space-y-2">
          {items.map(pk => (
            <li key={pk.id} className="flex items-center justify-between text-xs text-[var(--text-secondary,rgba(255,255,255,.6))]">
              <span>{pk.friendly_name || 'Passkey'} · added {fmt(pk.created_at)} · last used {fmt(pk.last_used_at)}</span>
              <button onClick={() => remove(pk, null)} disabled={busy} className="text-red-500 hover:text-red-600 disabled:opacity-50">Remove</button>
            </li>
          ))}
        </ul>
      )}

      {msg && <p className={`text-xs mt-3 ${msg.ok ? 'text-emerald-400' : 'text-red-500'}`}>{msg.text}</p>}

      {stepUpOpen && pendingRemove && (
        <StepUpSheet
          reason="Removing a passkey changes how you sign in — confirm it's you."
          onCancel={() => { setStepUpOpen(false); setPendingRemove(null) }}
          onVerified={token => { setStepUpOpen(false); void remove(pendingRemove, token) }}
        />
      )}
    </div>
  )
}
