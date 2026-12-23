'use client'
import { useCallback, useEffect, useState } from 'react'
import { formatAuDate } from '@/lib/date-au'
import { KIND_WORDS, timeWords, type JobKind } from '@/lib/staff/hiring'
import { Go, pCard, Pick, pText, Shell, T } from '@/components/staff/public-ui'

interface View { business: string; job: string | null; first_name: string; stage_words: string; closed: boolean; interview: { times: string[]; place: string; chosen: string | null } | null; trial: { start: string; end: string; rate_cents: number; place: string; answer: string | null } | null; offer: { position: string; kind: JobKind; start_date: string; rate_cents: number; words: string; answer: string | null } | null }
const rate = (c: number) => `$${(c / 100).toFixed(2)} an hour`

export function MyApplication({ token }: { token: string }) {
  const [v, setV] = useState<View | null>(null), [gone, setGone] = useState(''), [time, setTime] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [sure, setSure] = useState(false)
  const load = useCallback(async () => { try { const r = await fetch('/api/public/jobs/my/' + token), j = await r.json() as View & { error?: string }; if (r.ok) setV(j); else setGone(j.error ?? 'This page could not be loaded.') } catch { setGone('This page could not be loaded. Check your signal and try again.') } }, [token])
  useEffect(() => { void load() }, [load])
  const act = async (body: Record<string, string>) => {
    setBusy(true); setErr('')
    try { const r = await fetch('/api/public/jobs/my/' + token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({})) as View & { error?: string }; if (r.ok) setV(j); else { setErr(j.error ?? 'That did not save. Try again.'); void load() } } catch { setErr('That did not save: the connection dropped. Try again.') } finally { setBusy(false); setSure(false) }
  }
  if (gone) return <Shell><h1 style={{ fontWeight: 700, fontSize: 24 }}>This link isn’t working</h1><p style={pText}>{gone}</p></Shell>
  if (!v) return <Shell><div aria-busy="true" aria-label="Loading" style={{ height: 220, borderRadius: 16, background: '#E3EAE5' }} /></Shell>
  const i = v.interview, t = v.trial, o = v.offer
  return (
    <Shell>
      <p style={{ fontSize: 15, fontWeight: 600, color: T.muted, margin: 0 }}>{v.business}{v.job ? `: ${v.job}` : ''}</p>
      <h1 style={{ fontWeight: 700, fontSize: 26, margin: '4px 0 6px' }}>Hi {v.first_name}</h1>
      <p role="status" style={{ ...pText, fontSize: 17 }}>{v.stage_words}</p>
      {i && <section style={pCard}><b style={{ fontSize: 17 }}>Interview</b><p style={pText}>Where: {i.place}</p>
        {i.chosen ? <p style={{ ...pText, fontWeight: 700 }}>{timeWords(i.chosen)}</p> : <>{i.times.map(x => <Pick key={x} name="time" on={time === x} onPick={() => setTime(x)}>{timeWords(x)}</Pick>)}<Go disabled={busy || !time} onClick={() => void act({ action: 'pick_time', time })}>Book this time</Go><p style={{ ...pText, color: T.muted }}>If none of these work, contact {v.business}.</p></>}</section>}
      {t && <section style={pCard}><b style={{ fontSize: 17 }}>Paid trial shift</b><p style={pText}>{timeWords(t.start)} until {t.end.slice(11, 16)}<br />Where: {t.place}<br />Pay: {rate(t.rate_cents)}. You are paid for every hour.</p>{!t.answer && <><Go disabled={busy} onClick={() => void act({ action: 'trial', answer: 'yes' })}>Yes, I’ll be there</Go><Go quiet disabled={busy} onClick={() => void act({ action: 'trial', answer: 'no' })}>No thanks</Go></>}</section>}
      {o && <section style={pCard}><b style={{ fontSize: 17 }}>Your offer</b><p style={pText}>{o.position}, {KIND_WORDS[o.kind].toLowerCase()}<br />Starting {formatAuDate(o.start_date)}<br />Base rate {rate(o.rate_cents)}, plus super</p>{o.words && <p style={{ ...pText, whiteSpace: 'pre-wrap' }}>{o.words}</p>}{!o.answer && <><p style={{ ...pText, color: T.muted }}>Saying yes tells {v.business} you want the job. You read and sign the paperwork after that.</p><Go disabled={busy} onClick={() => void act({ action: 'offer', answer: 'yes' })}>Yes, I want the job</Go><Go quiet disabled={busy} onClick={() => void act({ action: 'offer', answer: 'no' })}>No thanks</Go></>}</section>}
      {err && <p role="alert" style={{ ...pText, color: T.red, fontWeight: 600 }}>{err}</p>}
      {!v.closed && <div style={{ marginTop: 22 }}>{sure ? <><p style={pText}>Withdraw your application? {v.business} will see that you have.</p><Go quiet disabled={busy} onClick={() => void act({ action: 'withdraw' })}>Yes, withdraw</Go></> : <button type="button" onClick={() => setSure(true)} style={{ minHeight: 44, background: 'none', border: 'none', padding: 0, color: T.muted, fontSize: 15, textDecoration: 'underline', fontFamily: 'inherit', cursor: 'pointer' }}>Withdraw my application</button>}</div>}
    </Shell>
  )
}
