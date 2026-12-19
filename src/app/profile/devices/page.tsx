'use client'
// FIX-SWEEP-B — moved to the app dark palette; old light colours are listed in src/app/profile/page.tsx.
// AUTH-HARDEN-1 P4 — Devices & sessions. Lists where this account is signed in (or, until the parked
// DDL lands, where it has been SEEN), "Sign out everywhere else", and per-session sign-out.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'

interface DeviceView {
  session_id: string | null
  device: string
  ip_masked: string | null
  location: string | null
  first_seen: string | null
  last_active: string | null
  current: boolean
  strong: boolean
}

function when(v: string | null): string {
  if (!v) return 'unknown'
  const t = new Date(v)
  return Number.isNaN(t.getTime()) ? 'unknown' : t.toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

export default function DevicesPage() {
  const [devices, setDevices] = useState<DeviceView[]>([])
  const [source, setSource] = useState<'sessions' | 'sightings' | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // FIX-MOBILE-2 — "Nothing to show yet." flashed for ~1 s before the device list arrived; the empty
  // state now waits for the first load to finish.
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/account/security/sessions')
      if (res.status === 401) { window.location.href = '/login?redirectTo=/profile/devices'; return }
      const json = await res.json()
      if (!res.ok) { setLoadErr('Could not load your devices right now.'); return }
      setLoadErr(null); setSource(json.source); setDevices(json.devices ?? [])
    } catch {
      setLoadErr('Could not load your devices right now.')
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  async function signOutOthers() {
    setBusy(true); setMsg(null)
    const res = await fetch('/api/account/security/sessions', { method: 'POST' })
    setBusy(false)
    if (!res.ok) { setMsg({ ok: false, text: 'Could not sign out the other devices — try again.' }); return }
    setMsg({ ok: true, text: 'Every other device is signed out. They will need your password (and code or passkey) to get back in.' })
    await load()
  }

  async function revoke(id: string) {
    setBusy(true); setMsg(null)
    const res = await fetch(`/api/account/security/sessions?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    setBusy(false)
    if (!res.ok) { setMsg({ ok: false, text: 'Could not sign that device out — try "Sign out everywhere else".' }); return }
    setMsg({ ok: true, text: 'That device is signed out.' })
    await load()
  }

  return (
    <div className="min-h-screen bg-[var(--bg-base,#0d0d14)] p-6">
      <div className="max-w-2xl mx-auto">
        <Link href="/profile" className="text-xs text-[var(--text-tertiary,rgba(255,255,255,.4))] hover:text-[var(--text-primary,#e8ede7)]">← Account</Link>
        <h1 className="text-lg font-semibold text-[var(--text-primary,#e8ede7)] mt-4">Devices &amp; sessions</h1>
        <p className="text-xs text-[var(--text-secondary,rgba(255,255,255,.6))] mt-1">
          Don&apos;t recognise one? Sign out everywhere else, then change your password.
        </p>

        <div className="mt-4 flex gap-2">
          <button onClick={signOutOthers} disabled={busy}
            className="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style={{ background: '#2D5240' }}>
            {busy ? 'Working…' : 'Sign out everywhere else'}
          </button>
          <Link href="/profile#password" className="px-4 py-2 rounded-lg text-sm font-medium border border-[rgba(255,255,255,.1)] text-[var(--text-secondary,rgba(255,255,255,.6))]">
            Change password
          </Link>
        </div>
        {msg && <p className={`text-xs mt-3 ${msg.ok ? 'text-emerald-400' : 'text-red-500'}`}>{msg.text}</p>}

        {source === 'sightings' && (
          <p className="text-xs text-[var(--text-secondary,rgba(255,255,255,.6))] mt-4 bg-[var(--bg-surface,#13131a)] border border-[rgba(255,255,255,.08)] rounded-lg p-3">
            Showing the devices this account has been <strong>seen</strong> on in the last 90 days. Signing out a single device
            is not switched on yet — &quot;Sign out everywhere else&quot; works now and covers every one of them.
          </p>
        )}
        {loadErr && <p className="text-xs text-red-500 mt-4">{loadErr}</p>}

        <div className="bg-[var(--bg-surface,#13131a)] rounded-2xl border border-[rgba(255,255,255,.08)] shadow-sm mt-4 divide-y divide-[rgba(255,255,255,.05)]">
          {!loaded && !loadErr && <p className="px-5 py-4 text-xs text-[var(--text-tertiary,rgba(255,255,255,.4))]">Loading…</p>}
          {loaded && devices.length === 0 && !loadErr && <p className="px-5 py-4 text-xs text-[var(--text-tertiary,rgba(255,255,255,.4))]">Nothing to show yet.</p>}
          {devices.map((d, i) => (
            <div key={d.session_id ?? `seen-${i}`} className="px-5 py-3.5 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-[var(--text-primary,#e8ede7)]">
                  {d.device}
                  {d.current && <span className="ml-2 text-[11px] font-semibold text-emerald-400">THIS DEVICE</span>}
                  {d.strong && <span className="ml-2 text-[11px] text-[var(--text-tertiary,rgba(255,255,255,.4))]">verified with code</span>}
                </p>
                <p className="text-[11px] text-[var(--text-tertiary,rgba(255,255,255,.4))] mt-0.5">
                  {[d.location, d.ip_masked ? `IP ${d.ip_masked}` : null, `${source === 'sessions' ? 'last active' : 'last seen'} ${when(d.last_active)}`]
                    .filter(Boolean).join(' · ')}
                </p>
              </div>
              {source === 'sessions' && d.session_id && !d.current && (
                <button onClick={() => revoke(d.session_id as string)} disabled={busy}
                  className="text-xs text-red-500 hover:text-red-600 disabled:opacity-50">Sign out</button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
