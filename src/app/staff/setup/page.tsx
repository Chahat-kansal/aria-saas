'use client'
/**
 * TEAM-2 — the owner's set-up for the staff app, on one phone page: the wall tablet, tablet PINs, what is checked when
 * someone clocks (nothing, unless switched on here), notices waiting to go out, and the questions the clock records raise.
 * Owner only: every request is checked on the server.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { noticeWords, RADIUS_MAX, RADIUS_MIN, type ClockSettings } from '@/lib/staff/clock-checks'
import { WorkRules } from '@/components/staff-app/WorkRules'
import { MoneyDetails, SkillsList } from '@/components/staff-app/OwnerExtras'
import { Btn, Card, dayWords, FIELD, Label, Note, PageTop, send, Sheet, T, Title } from '@/components/staff-app/ui'

interface Person { id: string; name: string; has_login: boolean; has_pin: boolean; agreed: boolean | null }
interface Settings { clock: ClockSettings; timezone: string; kiosks: Array<{ id: string; name: string; created_at: string }>; people: Person[]; questions: Array<{ sheet_id: string; name: string; date: string; kind: string; text: string }>; photos: Array<{ action: string; at: string; path: string; name: string }> }
interface OwnerNotices { mirror: Array<{ id: string; title: string; body: string; at: string }>; held: Array<{ id: string; to: string; title: string; body: string; waiting: string }>; phones_can_buzz: boolean }
const SET = '/api/staff/app-settings', KIOSK = '/api/staff/portal/kiosk', NOTICES = '/api/staff/notices'

function Switch({ on, label, sub, onChange, busy }: { on: boolean; label: string; sub: string; onChange: (v: boolean) => void; busy?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={busy} onClick={() => onChange(!on)} style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 14, minHeight: 60, padding: '8px 0', background: 'none', border: 'none', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer' }}>
      <span><span style={{ display: 'block', fontSize: 15.5, fontWeight: 600, color: T.ink }}>{label}</span><span style={{ display: 'block', fontSize: 14, color: T.muted, lineHeight: 1.4 }}>{sub}</span></span>
      <span aria-hidden="true" style={{ flexShrink: 0, width: 52, height: 32, borderRadius: 16, background: on ? T.deep : '#c6d1cb', position: 'relative', transition: 'background .15s' }}><span style={{ position: 'absolute', top: 3, left: on ? 23 : 3, width: 26, height: 26, borderRadius: 13, background: '#fff', transition: 'left .15s' }} /></span>
    </button>
  )
}

export default function StaffAppSetup() {
  const [d, setD] = useState<Settings | null>(null), [n, setN] = useState<OwnerNotices | null>(null), [state, setState] = useState<'loading' | 'ok' | 'denied' | 'failed'>('loading')
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState(''), [radius, setRadius] = useState(''), [pinFor, setPinFor] = useState<Person | null>(null), [pin, setPin] = useState(''), [urgent, setUrgent] = useState<OwnerNotices['held'][number] | null>(null), [reason, setReason] = useState('')
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([fetch(SET), fetch(NOTICES)])
      if (a.status === 401 || a.status === 403 || a.status === 400) { setState('denied'); return }
      if (!a.ok) throw new Error()
      const j = await a.json() as Settings
      setD(j); setRadius(String(j.clock.radius_m)); setState('ok')
      if (b.ok) setN(await b.json() as OwnerNotices)
    } catch { setState(s => (s === 'ok' ? s : 'failed')) }
  }, [])
  useEffect(() => { void load() }, [load])
  const closePin = useCallback(() => { setPinFor(null); setPin('') }, []), closeUrgent = useCallback(() => { setUrgent(null); setReason('') }, [])

  if (state === 'denied') return <Card style={{ marginTop: 40 }}><h1 style={{ fontFamily: T.display, fontSize: 24, color: T.ink, margin: 0 }}>This page is for the owner</h1><p style={{ fontSize: 15, color: T.muted, lineHeight: 1.5 }}>Sign in with the owner&apos;s login to set up the staff app.</p><a href="/login" style={{ color: T.deep, fontWeight: 600, fontSize: 15 }}>Go to sign in</a></Card>
  if (!d) return state === 'failed' ? <Card style={{ marginTop: 40 }}><Note>This page could not be loaded. Check your connection.</Note><Btn style={{ width: '100%', marginTop: 12 }} onClick={() => { setState('loading'); void load() }}>Try again</Btn></Card> : <div aria-busy="true" aria-label="Loading" className="animate-pulse">{[90, 160, 200].map((h, i) => <div key={i} style={{ height: h, borderRadius: 18, background: 'rgba(45,82,64,.08)', marginBottom: 14 }} />)}</div>

  const patch = async (key: string, body: Record<string, unknown>, ok: string) => {
    setBusy(key); setErr(''); setSaid('')
    const r = await send(SET, 'PATCH', body)
    setBusy('')
    if (r.ok) { setSaid(ok); await load() } else setErr(r.error)
  }
  const here = () => {
    setErr(''); setSaid('')
    if (!('geolocation' in navigator)) { setErr('This device cannot give a location.'); return }
    setBusy('here')
    navigator.geolocation.getCurrentPosition(
      p => { setBusy(''); if (p.coords.accuracy > 150) { setErr(`This device is only sure to within ${Math.round(p.coords.accuracy)} m. Try again near a window, or on a phone.`); return } void patch('here', { lat: p.coords.latitude, lng: p.coords.longitude }, 'Saved. This spot is the venue.') },
      () => { setBusy(''); setErr('The location was not shared. Allow it for this page, then try again.') }, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 },
    )
  }
  const makeKiosk = async () => {
    setBusy('kiosk'); setErr('')
    const r = await send(KIOSK, 'POST', { action: 'register', name: 'Wall tablet' })
    setBusy('')
    if (!r.ok) { setErr(r.error); return }
    try { localStorage.setItem('aria-kiosk-key', String(r.data.key)) } catch { setErr('This device could not keep the tablet key. Check it is not in private browsing.'); return }
    window.location.href = '/staff/kiosk'
  }
  const savePin = async () => {
    if (!pinFor) return
    setBusy('pin'); setErr('')
    const r = await send(KIOSK, 'POST', { action: 'set_pin', staff_id: pinFor.id, pin })
    setBusy('')
    if (r.ok) { setSaid(`Tablet PIN set for ${pinFor.name}. Tell them in person.`); closePin(); await load() } else setErr(r.error)
  }
  const sendUrgent = async () => {
    if (!urgent) return
    setBusy('urgent'); setErr('')
    const r = await send(NOTICES, 'POST', { id: urgent.id, reason })
    setBusy('')
    if (r.ok) { setSaid(`Sent to ${urgent.to} now.`); closeUrgent(); await load() } else setErr(r.error)
  }
  const openPhoto = async (path: string) => { try { const r = await fetch(`${SET}?photo=${encodeURIComponent(path)}`); const j = await r.json() as { url?: string }; if (j.url) window.open(j.url, '_blank', 'noopener'); else setErr('That photo could not be opened.') } catch { setErr('That photo could not be opened.') } }
  const c = d.clock, point = c.lat !== null && c.lng !== null, checking = c.location || c.photo
  const preview = noticeWords({ ...c, location: c.location || !c.photo })

  return (
    <div>
      <PageTop title="Staff app set-up" sub="The wall tablet, what is checked at the clock, and notices to your team." />
      {said && <Note tone="good">{said}</Note>}
      {err && <Note>{err}</Note>}

      <MoneyDetails />
      <SkillsList />

      <Title>First days and recipes</Title>
      <Card><p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>Set up a new person&apos;s first days, and sign people off on recipes. Rules and policies are in the Handbook on your Staff page.</p><Link href="/staff/papers" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 12, borderRadius: 13, border: '1px solid #cfd9d3', color: T.ink, fontSize: 15, fontWeight: 600, textDecoration: 'none' }}>Open</Link></Card>

      <WorkRules />

      <Title>Wall tablet clock</Title>
      <Card>
        <p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>A tablet on the wall where people tap their name and type a PIN. It keeps working with no internet and sends the times when it is back.</p>
        {d.kiosks.map(k => (
          <div key={k.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 12, paddingTop: 12, borderTop: '1px solid ' + T.line }}>
            <span style={{ fontSize: 15, color: T.ink }}><b>{k.name}</b><br /><span style={{ fontSize: 13.5, color: T.muted }}>Set up {dayWords(k.created_at)}</span></span>
            <Btn kind="warn" busy={busy === 'off' + k.id} onClick={async () => { setBusy('off' + k.id); const r = await send(KIOSK, 'POST', { action: 'revoke', id: k.id }); setBusy(''); if (r.ok) { setSaid('That tablet can no longer clock anyone.'); await load() } else setErr(r.error) }}>Switch off</Btn>
          </div>
        ))}
        <Btn style={{ width: '100%', marginTop: 14 }} busy={busy === 'kiosk'} onClick={() => void makeKiosk()}>Make this tablet the clock</Btn>
        <p style={{ margin: '8px 0 0', fontSize: 13.5, color: T.muted, lineHeight: 1.45 }}>Do this on the tablet itself. Afterwards you can sign out of it: the clock keeps working on its own key and can do nothing else.</p>
      </Card>

      <Title>Tablet PINs</Title>
      <Card style={{ padding: '4px 16px' }}>
        {d.people.map((p, i) => (
          <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, minHeight: 60, borderTop: i ? '1px solid ' + T.line : 'none' }}>
            <span style={{ fontSize: 15, color: T.ink, minWidth: 0, overflowWrap: 'anywhere' }}>{p.name}<span style={{ display: 'block', fontSize: 13.5, color: p.has_pin ? T.deep : T.muted }}>{p.has_pin ? 'Has a PIN' : p.has_login ? 'No PIN yet. They can set one in their app.' : 'No PIN yet'}</span></span>
            <Btn kind="plain" style={{ flexShrink: 0 }} onClick={() => { setPinFor(p); setPin(''); setErr('') }}>{p.has_pin ? 'Change' : 'Set PIN'}</Btn>
          </div>
        ))}
        {!d.people.length && <p style={{ fontSize: 15, color: T.muted, margin: '14px 0' }}>Add your team on the Staff page first.</p>}
      </Card>

      <Title>Checks when someone clocks on their phone</Title>
      <Card>
        <p style={{ margin: '0 0 6px', fontSize: 15, color: T.ink, lineHeight: 1.5 }}>Both are off unless you switch them on. Each person reads the notice below and agrees once. Someone who says no can still clock, and you see “no location” on that timesheet.</p>
        <div style={{ borderTop: '1px solid ' + T.line, paddingTop: 6 }}>
          <div style={{ fontSize: 15, color: T.ink, margin: '8px 0' }}><b>Where the venue is:</b> {point ? 'set' : 'not set yet'}</div>
          <Btn kind={point ? 'plain' : 'main'} style={{ width: '100%' }} busy={busy === 'here'} onClick={here}>{point ? 'Set it again from where I am now' : 'Use where I am now'}</Btn>
          <p style={{ margin: '6px 0 0', fontSize: 13.5, color: T.muted, lineHeight: 1.45 }}>Stand inside the venue when you tap this.</p>
        </div>
        <Switch on={c.location} busy={busy === 'location'} label="Location check" sub={`Keeps only how far the phone was from the venue at that tap. Never a map, never between taps.`} onChange={v => void patch('location', { location: v }, v ? 'Location check is on. Staff are asked to agree the next time they clock.' : 'Location check is off.')} />
        {c.location && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', marginBottom: 6 }}>
            <Label text={`Counts as "at work" within (metres, ${RADIUS_MIN} to ${RADIUS_MAX})`}><input inputMode="numeric" value={radius} onChange={e => setRadius(e.target.value.replace(/\D/g, '').slice(0, 4))} style={FIELD} /></Label>
            <Btn kind="plain" busy={busy === 'radius'} disabled={!radius || Number(radius) < RADIUS_MIN || Number(radius) > RADIUS_MAX || Number(radius) === c.radius_m} onClick={() => void patch('radius', { radius_m: Number(radius) }, 'Distance saved.')}>Save</Btn>
          </div>
        )}
        <div style={{ borderTop: '1px solid ' + T.line }}>
          <Switch on={c.photo} busy={busy === 'photo'} label="Photo at clock in and out" sub="One photo, opened only by you. Nothing compares faces." onChange={v => void patch('photo', { photo: v }, v ? 'Photos are on. Staff are asked to agree the next time they clock.' : 'Photos are off.')} />
        </div>
        <div style={{ marginTop: 10, background: T.tint, borderRadius: 12, padding: '12px 14px' }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: T.deep, marginBottom: 6 }}>{checking ? 'The notice your staff read and agree to' : 'What staff would read if you switched the location check on'}</div>
          <p style={{ margin: '0 0 6px', fontSize: 14.5, fontWeight: 600, color: T.ink, lineHeight: 1.45 }}>{preview.title}.</p>
          {preview.lines.map(l => <p key={l} style={{ margin: '0 0 6px', fontSize: 14, color: T.ink, lineHeight: 1.45 }}>{l}</p>)}
        </div>
        {checking && <p style={{ margin: '10px 0 0', fontSize: 14, color: T.muted, lineHeight: 1.45 }}>Agreed so far: {d.people.filter(p => p.agreed).map(p => p.name.split(' ')[0]).join(', ') || 'nobody yet'}.</p>}
      </Card>

      {d.questions.length > 0 && (
        <>
          <Title>Worth a quick look</Title>
          <Card style={{ padding: '4px 16px' }}>
            {d.questions.map((q, i) => <p key={q.sheet_id + q.kind} style={{ margin: 0, padding: '12px 0', borderTop: i ? '1px solid ' + T.line : 'none', fontSize: 15, lineHeight: 1.45, color: T.ink }}><b>{q.name}, {dayWords(q.date)}.</b> {q.text}</p>)}
          </Card>
          <p style={{ margin: '8px 4px 0', fontSize: 13.5, color: T.muted, lineHeight: 1.45 }}>These are questions, not findings. Each one is on that person&apos;s timesheet, which still waits for your approval.</p>
        </>
      )}

      {d.photos.length > 0 && (
        <>
          <Title>Clock photos, last two weeks</Title>
          <Card style={{ padding: '4px 16px' }}>
            {d.photos.map((p, i) => <div key={p.path} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, minHeight: 56, borderTop: i ? '1px solid ' + T.line : 'none' }}><span style={{ fontSize: 15, color: T.ink }}>{p.name}, clock {p.action === 'in' ? 'in' : 'out'}<span style={{ display: 'block', fontSize: 13.5, color: T.muted }}>{new Date(p.at).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: d.timezone })}</span></span><Btn kind="plain" onClick={() => void openPhoto(p.path)}>Open</Btn></div>)}
          </Card>
        </>
      )}

      {n && (
        <>
          <Title>Notices waiting to go out</Title>
          <Card style={{ padding: n.held.length ? '4px 16px' : 16 }}>
            {!n.held.length && <p style={{ margin: 0, fontSize: 15, color: T.muted, lineHeight: 1.5 }}>Nothing is waiting. Notices sent in the evening or on someone&apos;s day off wait for their morning or their next shift. A change to a shift within 12 hours goes straight through.</p>}
            {n.held.map((h, i) => (
              <div key={h.id} style={{ padding: '12px 0', borderTop: i ? '1px solid ' + T.line : 'none' }}>
                <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: T.ink }}><b>To {h.to}: {h.title}.</b> {h.body}</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 6 }}><span style={{ fontSize: 13.5, color: T.muted }}>{h.waiting}</span><Btn kind="plain" style={{ flexShrink: 0 }} onClick={() => { setUrgent(h); setReason(''); setErr('') }}>Send now</Btn></div>
              </div>
            ))}
          </Card>
          {n.mirror.length > 0 && (
            <>
              <Title>What your team told you</Title>
              <Card style={{ padding: '4px 16px' }}>{n.mirror.slice(0, 12).map((m, i) => <p key={m.id} style={{ margin: 0, padding: '12px 0', borderTop: i ? '1px solid ' + T.line : 'none', fontSize: 15, lineHeight: 1.45, color: T.ink }}>{m.body}<span style={{ display: 'block', fontSize: 13.5, color: T.muted }}>{new Date(m.at).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: d.timezone })}</span></p>)}</Card>
            </>
          )}
        </>
      )}

      {pinFor && (
        <Sheet title={`Tablet PIN for ${pinFor.name}`} onClose={closePin}>
          <Label text="4 to 6 digits"><input inputMode="numeric" autoComplete="off" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} style={{ ...FIELD, fontSize: 22, letterSpacing: 6 }} /></Label>
          <p style={{ fontSize: 14, color: T.muted, lineHeight: 1.45, margin: '8px 0 0' }}>Only for the wall tablet. It is not their till PIN and should not be the same.</p>
          <Btn style={{ width: '100%', marginTop: 14 }} disabled={pin.length < 4} busy={busy === 'pin'} onClick={() => void savePin()}>Save PIN</Btn>
          {err && <Note>{err}</Note>}
        </Sheet>
      )}
      {urgent && (
        <Sheet title={`Send to ${urgent.to} now?`} onClose={closeUrgent}>
          <p style={{ fontSize: 15, color: T.ink, lineHeight: 1.5, margin: '0 0 4px' }}>{urgent.body}</p>
          <p style={{ fontSize: 14, color: T.muted, lineHeight: 1.45, margin: '0 0 4px' }}>This is {urgent.waiting.toLowerCase()} so it does not reach them outside work. Sending it now is your call, and the reason is kept with the notice.</p>
          <Label text="Why can't it wait?"><input value={reason} onChange={e => setReason(e.target.value.slice(0, 200))} style={FIELD} placeholder="For example: the delivery moved to 6 am" /></Label>
          <Btn style={{ width: '100%', marginTop: 14 }} disabled={reason.trim().length < 3} busy={busy === 'urgent'} onClick={() => void sendUrgent()}>Send it now as urgent</Btn>
          {err && <Note>{err}</Note>}
        </Sheet>
      )}
    </div>
  )
}
