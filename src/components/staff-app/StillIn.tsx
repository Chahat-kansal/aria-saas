'use client'
import { useEffect, useState } from 'react'
import { timedFetch } from '@/lib/staff/timed-fetch'
import { loginClient } from './login-client'
import { Btn, Note, send, T } from './ui'

/** What the staff app keeps on this phone is this person's own: it goes when they leave, so the next person on this phone never sees it. */
export async function clearKept() {
  try { sessionStorage.removeItem('aria-staff-home') } catch { /* private mode */ }
  try { localStorage.removeItem('aria-staff-checks'); localStorage.removeItem('aria-staff-goal'); for (const k of await caches.keys()) if (k.startsWith('staff-')) await caches.delete(k) } catch { /* no cache storage */ }
}
export const CHECK_MS = 60_000
/** TEAM-8 S3 — true only when the server says so. No signal, a slow answer or a server fault never signs anyone out. */
async function mustLeave(): Promise<boolean> {
  try {
    const r = await timedFetch('/api/staff/portal/session')
    if (!r.ok) return false
    const { state } = await r.json() as { state?: string }
    if (state === 'off') return true
    if (state !== 'signed_out') return false
    const supabase = await loginClient()
    if (!supabase) return false
    // The server saw no login. This phone asks the sign-in service itself before it believes that.
    const { data, error } = await supabase.auth.getUser()
    return !data.user && !!error && error.name !== 'AuthRetryableFetchError'
  } catch { return false }
}
/** Asks when the app opens, when it comes back to the front, and every minute it is open. */
export function useStillIn(on: boolean, leave: () => void) {
  useEffect(() => {
    if (!on) return
    let live = true, asking = false
    const ask = async () => { if (asking || document.visibilityState === 'hidden') return; asking = true; const out = await mustLeave(); asking = false; if (out && live) { live = false; leave() } }
    void ask()
    const t = setInterval(() => void ask(), CHECK_MS), back = () => void ask()
    document.addEventListener('visibilitychange', back)
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', back) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])
}

/** "Sign out of all my phones", for the person themselves. Two taps. */
export function SignOutAll({ leave }: { leave: () => void }) {
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const go = async () => { setBusy(true); setError(''); const r = await send('/api/staff/portal/sign-out-all', 'POST'); setBusy(false); if (r.ok) leave(); else setError(r.error) }
  if (!asking) return <Btn data-testid="sign-out-all" kind="plain" style={{ width: '100%', marginTop: 10 }} onClick={() => setAsking(true)}>Sign out of all my phones</Btn>
  return (
    <div style={{ marginTop: 14 }}>
      <p style={{ margin: '0 0 10px', fontSize: 15, color: T.ink, lineHeight: 1.5 }}>Lost a phone? This signs you out everywhere, this phone too, and stops your calendar link. Then sign in again on the phone you have.</p>
      <div style={{ display: 'flex', gap: 10 }}><Btn data-testid="sign-out-all-confirm" busy={busy} onClick={() => void go()}>Yes, sign out everywhere</Btn><Btn kind="plain" disabled={busy} onClick={() => setAsking(false)}>Not now</Btn></div>
      {error && <Note>{error}</Note>}
    </div>
  )
}
