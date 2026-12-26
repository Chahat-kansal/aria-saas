'use client'
/** TEAM-2 — my shifts in my phone's own calendar. */
import { useCallback, useEffect, useState } from 'react'
import { readOr } from '@/lib/staff/timed-fetch'
import { Btn, Card, Failed, FIELD, fs, Label, Note, send, T, Title } from './ui'
import { useWords } from './words'

const URL = '/api/staff/portal/calendar'
export function CalendarCard() {
  const { w } = useWords()
  const [on, setOn] = useState<boolean | null>(null), [link, setLink] = useState(''), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState('')
  const [missed, setMissed] = useState(false), load = useCallback(async () => { const j = await readOr<{ on: boolean }>(URL); setMissed(!j); if (j) setOn(j.on) }, [])
  useEffect(() => { void load() }, [load])
  if (on === null) return missed ? <><Title>{w('Shifts in your calendar')}</Title><Failed what={w('Your calendar setting')} onTry={() => void load()} /></> : null
  const make = async () => { setBusy('make'); setErr(''); setSaid(''); const r = await send(URL, 'POST'); setBusy(''); if (r.ok) { setOn(true); setLink(window.location.origin + String(r.data.path)) } else setErr(r.error) }
  const stop = async () => { setBusy('stop'); setErr(''); const r = await send(URL, 'DELETE'); setBusy(''); if (r.ok) { setOn(false); setLink(''); setSaid(w('Off. The old address no longer works. Remove the calendar from your phone too.')) } else setErr(r.error) }
  const copy = async () => { try { await navigator.clipboard.writeText(link); setSaid(w('Copied.')) } catch { setErr(w('Hold the address to copy it.')) } }
  return (
    <>
      <Title>{w('Shifts in your calendar')}</Title>
      <Card>
        <p style={{ margin: 0, fontSize: fs(15), color: T.ink, lineHeight: 1.5 }}>{on && !link ? w('Your shifts are shared with your calendar. Lost the address, or shared it by mistake? Make a new one and the old one stops.') : w('See your shifts in the calendar you already use. It has your shift times only: no pay and nobody else’s name.')}</p>
        {link && <>
          <a data-testid="calendar-add" href={link.replace(/^https?:/, 'webcal:')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 12, borderRadius: 10, background: T.deep, color: '#fff', fontSize: fs(15), fontWeight: 600, textDecoration: 'none' }}>{w('Add to this phone’s calendar')}</a>
          <Label text={w('Or add this address as a calendar in another app')}><input readOnly value={link} onFocus={e => e.target.select()} style={{ ...FIELD, fontSize: fs(14.5) }} /></Label>
          <Btn kind="soft" style={{ marginTop: 10 }} onClick={() => void copy()}>{w('Copy the address')}</Btn>
          <p style={{ fontSize: fs(14.5), color: T.muted, lineHeight: 1.45, margin: '10px 0 0' }}>{w('Keep it to yourself: anyone with it can see your shifts. It is shown once. Your calendar decides how often it checks, so look here for changes on the day.')}</p>
        </>}
        <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>{!link && <Btn data-testid="calendar-on" kind={on ? 'plain' : 'main'} busy={busy === 'make'} onClick={() => void make()}>{on ? w('Make a new address') : w('Set it up')}</Btn>}{on && <Btn data-testid="calendar-off" kind="plain" busy={busy === 'stop'} onClick={() => void stop()}>{w('Turn it off')}</Btn>}</div>
        {said && <Note tone="good">{said}</Note>}{err && <Note>{err}</Note>}
      </Card>
    </>
  )
}
