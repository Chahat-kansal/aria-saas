'use client'
/**
 * TEAM-2 — this person's phone notifications: on or off for this phone, and when it may buzz. (TEAM-8: the notices themselves are in the one list, Inbox.tsx.)
 * Offered only when the venue can send them; when it cannot, nothing here mentions them. Urgent ones, which only the owner can mark, always come through.
 */
import { useCallback, useEffect, useState } from 'react'
import { Btn, Card, Failed, fs, Note, send, T } from './ui'
import { useWords } from './words'
import { timedFetch } from '@/lib/staff/timed-fetch'

interface Data { quiet: 'evenings' | 'work_days'; push: { key: string | null; devices: string[] } }
const URL = '/api/staff/portal/notices'

function keyBytes(base64: string): Uint8Array {
  const raw = atob((base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}

export function NoticeSettings() {
  const { w } = useWords()
  const [d, setD] = useState<Data | null>(null), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [here, setHere] = useState<string | null>(null), [missed, setMissed] = useState(false)
  const load = useCallback(async () => {
    try { const r = await timedFetch(URL, {}, 12_000); if (r.status === 401 || r.status === 403) return; if (!r.ok) throw new Error(); setD(await r.json() as Data); setMissed(false) } catch { setMissed(true) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    // Which of the venue's known devices is this phone.
    navigator.serviceWorker?.getRegistration('/staff/').then(reg => reg?.pushManager?.getSubscription()).then(s => setHere(s?.endpoint ?? null)).catch(() => undefined)
  }, [d?.push.key])
  if (!d) return missed ? <div style={{ marginTop: 22 }}><Failed what={w('Your phone notification settings')} onTry={() => void load()} /></div> : null

  const canBuzz = !!d.push.key && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  const on = !!here && d.push.devices.includes(here)
  const turnOn = async () => {
    setBusy('push'); setErr('')
    try {
      if (await Notification.requestPermission() !== 'granted') { setErr(w('Notifications are blocked for this app in your phone settings. Allow them there, then try again.')); setBusy(''); return }
      const reg = await navigator.serviceWorker.register('/staff-sw.js', { scope: '/staff/' })
      await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(d.push.key!) as BufferSource })
      const r = await send(URL, 'PUT', { subscription: sub.toJSON() })
      if (r.ok) { setHere(sub.endpoint); await load() } else setErr(r.error)
    } catch { setErr(w('This phone could not switch notifications on. Add the app to your home screen first, then try again.')) }
    setBusy('')
  }
  const turnOff = async () => { setBusy('push'); const r = await send(URL, 'DELETE', { endpoint: here }); setBusy(''); if (r.ok) await load(); else setErr(r.error) }
  const quiet = async (q: Data['quiet']) => { setD({ ...d, quiet: q }); const r = await send(URL, 'PATCH', { quiet: q }); if (!r.ok) setErr(r.error) }
  if (!canBuzz) return null

  return (
    <div style={{ marginTop: 22 }}>
      <Card>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div style={{ flex: '1 1 10rem', fontSize: fs(15), color: T.ink, lineHeight: 1.45 }}><b>{on ? w('Notifications are on for this phone') : w('Get these on your phone')}</b><br /><span style={{ fontSize: fs(14), color: T.muted }}>{w('Your roster, shift changes and answers to your requests.')}</span></div>
            {on ? <Btn kind="plain" busy={busy === 'push'} onClick={() => void turnOff()}>{w('Turn off')}</Btn> : <Btn busy={busy === 'push'} onClick={() => void turnOn()}>{w('Turn on')}</Btn>}
          </div>
          {on && (
            <div role="group" aria-label={w('When may your phone buzz?')} style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid ' + T.line }}>
              <div style={{ fontSize: fs(14), fontWeight: 600, color: T.ink, marginBottom: 8 }}>{w('When may your phone buzz?')}</div>
              {([['evenings', 'During the day', 'Evening and night notices wait for the morning.'], ['work_days', 'Only on days I work', 'Anything else waits for your next shift.']] as const).map(([v, name, sub]) => (
                <button type="button" key={v} aria-pressed={d.quiet === v} onClick={() => void quiet(v)} style={{ display: 'block', width: '100%', textAlign: 'start', minHeight: 56, marginBottom: 8, padding: '9px 13px', borderRadius: 12, fontFamily: 'inherit', cursor: 'pointer', background: d.quiet === v ? T.tint : '#fff', border: '1px solid ' + (d.quiet === v ? T.deep : T.rim), color: T.ink }}>
                  <span style={{ fontSize: fs(15), fontWeight: 600 }}>{d.quiet === v ? '✓ ' : ''}{w(name)}</span><span style={{ display: 'block', fontSize: fs(14), color: T.muted }}>{w(sub)}</span>
                </button>
              ))}
              <p style={{ fontSize: fs(14), color: T.muted, lineHeight: 1.45, margin: '4px 0 0' }}>{w('A change to a shift that starts within 12 hours, and anything your manager marks urgent, comes straight through. You can always open the app to look sooner.')}</p>
            </div>
          )}
      </Card>
      {err && <Note>{err}</Note>}
    </div>
  )
}
