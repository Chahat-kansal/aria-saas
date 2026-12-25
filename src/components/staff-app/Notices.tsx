'use client'
/**
 * TEAM-2 — the notices at the top of the inbox: the roster is out, a shift moved, leave was answered, a certificate is
 * about to lapse. Tapping one opens the screen it is about.
 *
 * Phone notifications are offered only when the venue can send them; when it cannot, nothing here mentions them. The
 * person chooses when their phone may buzz. Urgent ones, which only the owner can mark, always come through.
 */
import { readOr } from '@/lib/staff/timed-fetch'
import { LoadFailed } from './LoadFailed'
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { newsOf } from '@/lib/staff/notices'
import { askNew } from './new-count'
import { Btn, Card, Note, send, T, Title } from './ui'

interface NoticeView { id: string; kind: string; title: string; body: string; url: string; at: string; read: boolean; urgent: boolean }
interface Data { notices: NoticeView[]; unread: number; quiet: 'evenings' | 'work_days'; push: { key: string | null; devices: string[] } }
const URL = '/api/staff/portal/notices'

function ago(iso: string): string {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60_000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : new Date(iso).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })
}
function keyBytes(base64: string): Uint8Array {
  const raw = atob((base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}

export function Notices() {
  const router = useRouter()
  const [d, setD] = useState<Data | null>(null), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [here, setHere] = useState<string | null>(null), [all, setAll] = useState(false), [missed, setMissed] = useState(false)
  const load = useCallback(async () => {
    const j = await readOr<Data>(URL)
    setMissed(!j); if (j) { setD(j); void askNew() }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    // Which of the venue's known devices is this phone.
    navigator.serviceWorker?.getRegistration('/staff/').then(reg => reg?.pushManager?.getSubscription()).then(s => setHere(s?.endpoint ?? null)).catch(() => undefined)
  }, [d?.push.key])
  if (!d) return missed ? <div style={{ marginBottom: 18 }}><LoadFailed what="your notices" again={load} /></div> : null

  const open = async (n: NoticeView) => {
    if (!n.read) { setD({ ...d, notices: d.notices.map(x => (x.id === n.id ? { ...x, read: true } : x)), unread: Math.max(0, d.unread - 1) }); void send(URL, 'PATCH', { ids: [n.id] }).then(askNew) }
    router.push(n.url)
  }
  const readAll = async () => { setBusy('all'); const r = await send(URL, 'PATCH', { all: true }); setBusy(''); if (r.ok) void askNew(); if (r.ok) setD({ ...d, unread: 0, notices: d.notices.map(n => ({ ...n, read: true })) }); else setErr(r.error) }
  const canBuzz = !!d.push.key && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  const on = !!here && d.push.devices.includes(here)
  const turnOn = async () => {
    setBusy('push'); setErr('')
    try {
      if (await Notification.requestPermission() !== 'granted') { setErr('Notifications are blocked for this app in your phone settings. Allow them there, then try again.'); setBusy(''); return }
      const reg = await navigator.serviceWorker.register('/staff-sw.js', { scope: '/staff/' })
      await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(d.push.key!) as BufferSource })
      const r = await send(URL, 'PUT', { subscription: sub.toJSON() })
      if (r.ok) { setHere(sub.endpoint); await load() } else setErr(r.error)
    } catch { setErr('This phone could not switch notifications on. Add the app to your home screen first, then try again.') }
    setBusy('')
  }
  const turnOff = async () => { setBusy('push'); const r = await send(URL, 'DELETE', { endpoint: here }); setBusy(''); if (r.ok) await load(); else setErr(r.error) }
  const quiet = async (q: Data['quiet']) => { setD({ ...d, quiet: q }); const r = await send(URL, 'PATCH', { quiet: q }); if (!r.ok) setErr(r.error) }
  const list = all ? d.notices : d.notices.slice(0, 6)

  return (
    <div style={{ marginBottom: 22 }}>
      {d.notices.length > 0 && (
        <>
          <Title right={d.unread > 0 ? <button type="button" onClick={() => void readAll()} disabled={busy === 'all'} style={{ minHeight: 44, padding: '0 6px', background: 'none', border: 'none', color: T.deep, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>Mark all read</button> : undefined}>Notices{d.unread > 0 ? ` (${d.unread} new)` : ''}</Title>
          <Card style={{ padding: '2px 0' }}>
            {list.map((n, i) => (
              <button type="button" key={n.id} data-testid="notice" data-kind={newsOf(n.kind, n.body)} data-id={n.id} onClick={() => void open(n)} style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderTop: i ? '1px solid ' + T.line : 'none', padding: '13px 16px', minHeight: 56, fontFamily: 'inherit', cursor: 'pointer' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
                  <span style={{ fontSize: 14.5, fontWeight: n.read ? 500 : 700, color: n.urgent ? T.red : T.ink }}>{!n.read && <span aria-label="New" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: T.sage, marginRight: 7 }} />}{n.urgent ? 'Urgent: ' : ''}{n.title}</span>
                  <span style={{ fontSize: 13, color: T.muted, flexShrink: 0 }}>{ago(n.at)}</span>
                </span>
                <span style={{ display: 'block', fontSize: 15, lineHeight: 1.45, color: T.ink, marginTop: 3, overflowWrap: 'anywhere' }}>{n.body}</span>
              </button>
            ))}
          </Card>
          {d.notices.length > 6 && !all && <Btn kind="plain" style={{ width: '100%', marginTop: 10 }} onClick={() => setAll(true)}>Show {d.notices.length - 6} older</Btn>}
        </>
      )}
      {canBuzz && (
        <Card style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div style={{ fontSize: 15, color: T.ink, lineHeight: 1.45 }}><b>{on ? 'Notifications are on for this phone' : 'Get these on your phone'}</b><br /><span style={{ fontSize: 14, color: T.muted }}>{on ? 'Your roster, shift changes and answers to your requests.' : 'Your roster, shift changes and answers, without opening the app.'}</span></div>
            {on ? <Btn kind="plain" busy={busy === 'push'} onClick={() => void turnOff()}>Turn off</Btn> : <Btn busy={busy === 'push'} onClick={() => void turnOn()}>Turn on</Btn>}
          </div>
          {on && (
            <div role="group" aria-label="When your phone may buzz" style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid ' + T.line }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: T.ink, marginBottom: 8 }}>When may your phone buzz?</div>
              {([['evenings', 'During the day', 'Evening and night notices wait for the morning.'], ['work_days', 'Only on days I work', 'Anything else waits for your next shift.']] as const).map(([v, name, sub]) => (
                <button type="button" key={v} aria-pressed={d.quiet === v} onClick={() => void quiet(v)} style={{ display: 'block', width: '100%', textAlign: 'left', minHeight: 56, marginBottom: 8, padding: '9px 13px', borderRadius: 12, fontFamily: 'inherit', cursor: 'pointer', background: d.quiet === v ? T.tint : '#fff', border: '1px solid ' + (d.quiet === v ? T.deep : '#cfd9d3'), color: T.ink }}>
                  <span style={{ fontSize: 15, fontWeight: 600 }}>{d.quiet === v ? '✓ ' : ''}{name}</span><span style={{ display: 'block', fontSize: 13.5, color: T.muted }}>{sub}</span>
                </button>
              ))}
              <p style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.45, margin: '4px 0 0' }}>A change to a shift that starts within 12 hours, and anything your manager marks urgent, comes straight through. You can always open the app to look sooner.</p>
            </div>
          )}
        </Card>
      )}
      {err && <Note>{err}</Note>}
    </div>
  )
}
