'use client'
/**
 * ARIA-PHONE-7 — Clock off: the phone that lets its owner put it down. It looks over the shop the way they would before leaving, turning a light off for each thing that is
 * fine, and says "You're fine" only when everything was really read. Then it goes dark and quiet until they are back, or until something they chose to be woken for happens.
 */
import './space.css'
import './replay.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check as Tick, ChevronLeft, CircleHelp, Clock, TriangleAlert } from 'lucide-react'
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { canUseWebGL } from '@/lib/webgl/webgl-support'
import { buzz, reduced } from '@/lib/owner-phone/motion'
import { isNative, native } from '@/lib/owner-phone/native'
import { PushOptIn } from '@/components/owner-app/PushOptIn'
import { ALL_ON, howLong, UNTILS, verdict, WAKES, WAKE_WORDS, type Check, type Until, type WakeSet, type Woke } from '@/lib/owner-phone/rest'
import type { ShopRow } from '@/lib/owner-phone/space'
import { useLook } from './SpaceView'
import type { openReplay as OpenReplay } from './replay-scene'

interface Off { since: string; until: string; wake: WakeSet; woke: Woke[]; revenue: number; sales: number }
interface BackHome { since: string; ended: string; revenue: number; sales: number; woke: Woke[] }
interface State { off: Off | null; over: BackHome | null; wake: WakeSet; alerts: 'on' | 'off' | 'none' }
export const OFF_KEY = (id: string) => 'aria_phone_' + id + '_off'
const MARK = { ok: <Tick size={16} strokeWidth={3} aria-label="Fine" />, later: <Clock size={15} strokeWidth={2.4} aria-label="Can wait" />, look: <TriangleAlert size={15} strokeWidth={2.4} aria-label="Needs you" />, unknown: <CircleHelp size={16} strokeWidth={2.4} aria-label="Not checked" /> }
/** Once all are in, what needs the owner comes first. */
const FIRST = ['look', 'unknown', 'later', 'ok']
const sold = (b: { revenue: number; sales: number }) => (b.sales ? '$' + Math.round(b.revenue).toLocaleString('en-AU') + ' from ' + b.sales + (b.sales === 1 ? ' sale' : ' sales') : 'No sales')
const when = (iso: string) => { const d = new Date(iso), t = d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }), n = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); return n === 0 ? t : n === 1 ? t + ' tomorrow' : t + ' on ' + d.toLocaleDateString('en-AU', { weekday: 'long' }) }

/** The shop, still, with its lights at `light` (1 all on, 0 nearly dark). Drawn again only when a light goes out. */
function Shop({ rows, light, look }: { rows: ShopRow[]; light: number; look: ReturnType<typeof useLook> }) {
  const box = useRef<HTMLDivElement>(null), draw = useRef<((l: number) => void) | null>(null), now = useRef(light), raf = useRef(0)
  const [size, setSize] = useState('')
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width && r.height) setSize(Math.round(r.width) + 'x' + Math.round(r.height)) }); ro.observe(el); return () => ro.disconnect() }, [])
  useEffect(() => {
    const el = box.current; if (!el || !size || !rows.length || !canUseWebGL()) return
    let off = false, s: ReturnType<typeof OpenReplay> | null = null; const r = el.getBoundingClientRect(), c = document.createElement('canvas'); el.prepend(c)
    void import('./replay-scene').then(m => { if (off) return; s = m.openReplay(c, r.width, r.height, look, rows); s.play(null, 20 * 60); draw.current = l => s?.look({ turn: 0.52, lift: 0.7, zoom: 0.98, x: 0, z: 0 }, 0.1 + l * 1.15); draw.current(now.current); el.dataset.ready = '1' }).catch(() => { /* the words are enough */ })
    return () => { off = true; draw.current = null; s?.close(); c.remove(); delete el.dataset.ready }
  }, [rows, look, size])
  useEffect(() => {
    cancelAnimationFrame(raf.current); if (reduced()) { now.current = light; draw.current?.(light); return }
    const go = () => { now.current += (light - now.current) * 0.12; if (Math.abs(light - now.current) < 0.004) now.current = light; draw.current?.(now.current); if (now.current !== light) raf.current = requestAnimationFrame(go) }
    raf.current = requestAnimationFrame(go); return () => cancelAnimationFrame(raf.current)
  }, [light])
  return <div ref={box} className="sp-3d" aria-hidden="true" />
}

export default function RestView({ business }: { business: { id: string; slug: string; name: string } }) {
  const router = useRouter(), read = useReader(), look = useLook(business.id), base = '/owner/' + business.slug, url = '/api/owner/rest?business_id=' + encodeURIComponent(business.id)
  const [st, setSt] = useState<State | null>(null), [failed, setFailed] = useState(''), [got, setGot] = useState<{ checks: Check[]; open: boolean | null } | null>(null), [shown, setShown] = useState(0), [back, setBack] = useState<BackHome | null>(null), [floor, setFloor] = useState<ShopRow[] | null>(null)
  const [until, setUntil] = useState<Until>('morning'), [wake, setWake] = useState<WakeSet>(ALL_ON), [busy, setBusy] = useState(false), [bad, setBad] = useState(''), [calm, setCalm] = useState(false), [clock, setClock] = useState(''), [app, setApp] = useState(false)
  const rows = useMemo(() => floor ?? [], [floor])
  const framed = typeof window !== 'undefined' && window.self !== window.top, heard = useRef(0), dim = useRef(0)
  const mark = useCallback((u: string | null) => { try { if (u) localStorage.setItem(OFF_KEY(business.id), u); else localStorage.removeItem(OFF_KEY(business.id)) } catch { /* only the line on the home screen is lost */ } }, [business.id])

  const look2 = useCallback(async () => { setGot(null); setShown(0); try { setGot(await read<{ checks: Check[]; open: boolean | null }>(url + '&see=check', { what: 'your shop', fresh: true, quiet: true })) } catch { setGot({ checks: [], open: null }) } }, [read, url])
  const load = useCallback(async () => {
    setFailed('')
    try { const s = await read<State>(url, { what: 'this', fresh: true, quiet: true }); setSt(s); setWake(s.wake); mark(s.off?.until ?? null); heard.current = s.off?.woke.length ?? 0; if (s.over) setBack(s.over); else if (!s.off) void look2() }
    catch (e) { setFailed(/403|owner/i.test(String((e as Error)?.message)) ? 'Only the owner can use this.' : 'This did not load.') }
  }, [read, url, look2, mark])
  useEffect(() => { void load(); void read<{ rows: ShopRow[] }>('/api/owner/space?business_id=' + encodeURIComponent(business.id) + '&see=shop', { what: 'your floor', quiet: true }).then(r => setFloor(r.rows), () => setFloor([])); if (isNative()) void native<string[]>('can').then(c => setApp(Array.isArray(c) && c.includes('rest'))) }, [load, read, business.id])

  /* one at a time, so that it can be followed */
  const all = got?.checks ?? []
  useEffect(() => { if (!got) return; if (reduced()) { setShown(got.checks.length); return } if (shown >= got.checks.length) return; const t = window.setTimeout(() => { buzz(3); setShown(n => n + 1) }, shown ? 300 : 150); return () => window.clearTimeout(t) }, [got, shown])
  const done = !!got && shown >= all.length, v = done ? verdict(all, got.open) : null
  const fine = all.slice(0, shown).filter(c => c.state === 'ok' || c.state === 'later').length, light = !got || !all.length ? 1 : 1 - 0.8 * (fine / all.length)

  /* off: dark, and looking every minute for as long as the page is open */
  const off = st?.off ?? null, woke = off?.woke ?? []
  useEffect(() => {
    if (!off) return
    const tell = () => setClock(new Date().toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[ap]m/i, '')); tell()
    const t = window.setInterval(tell, 5000), ask = window.setInterval(() => { void read<State>(url, { what: 'your shop', fresh: true, quiet: true }).then(s => { setSt(s); if (s.over) setBack(s.over); const n = s.off?.woke.length ?? 0; if (n > heard.current) { heard.current = n; setCalm(false); buzz([180, 120, 180, 120, 260]) } }, () => {}) }, 60_000)
    return () => { window.clearInterval(t); window.clearInterval(ask) }
  }, [!!off, read, url]) // eslint-disable-line react-hooks/exhaustive-deps -- starts once for each rest
  const wakeUp = useCallback(() => { setCalm(false); window.clearTimeout(dim.current); dim.current = window.setTimeout(() => setCalm(true), 9000) }, [])
  useEffect(() => { if (off) wakeUp(); return () => window.clearTimeout(dim.current) }, [!!off, woke.length, wakeUp]) // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (b: object): Promise<Record<string, unknown> | null> => { setBusy(true); setBad(''); const r = await saveFetch('/api/owner/rest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ business_id: business.id, ...b }), inline: true }), j = await r.json().catch(() => null); setBusy(false); if (!r.ok || !j) { setBad(typeof j?.error === 'string' ? j.error : 'That did not go through. Please try again.'); return null } return j }
  const go = async () => { const j = await send({ op: 'start', until, wake }); if (j?.off) { buzz(20); heard.current = 0; const o = j.off as Off; mark(o.until); setSt(s => ({ ...(s as State), off: o })); void read<State>(url, { what: 'this', fresh: true, quiet: true }).then(setSt, () => {}) } }
  const home = async () => { const j = await send({ op: 'end' }); if (j) { buzz(12); mark(null); setSt(s => ({ ...(s as State), off: null, over: null })); setBack((j.back as BackHome | null) ?? { since: new Date().toISOString(), ended: new Date().toISOString(), revenue: 0, sales: 0, woke: [] }) } }
  const shutOver = async (then: () => void) => { if (st?.over) { await send({ op: 'end' }); mark(null) } then() }
  const chosen = WAKES.filter(k => wake[k]), list = (w: Woke[]) => <ul className="rs-list">{w.map(x => <li key={x.key} data-s="look"><i>{MARK.look}</i><span><b>{x.title}</b><small>{when(x.at)}. {x.body}</small></span></li>)}</ul>
  // who can really ring this phone when it is in a pocket
  const how = app ? 'This phone looks about every 15 minutes.' : st?.alerts === 'on' ? 'Your phone will ring, even when it is locked.' : st?.alerts === 'none' ? 'Alerts are not set up on Aria yet, so I can only wake you while this page is open.' : 'Alerts are off on this phone, so I can only wake you while this page is open.'

  if (off && !back) return (
    <div className="sp rp rs rs-off" data-design={look.design} data-theme="dark" data-calm={calm || undefined} onPointerDown={wakeUp}>
      <div className="rs-dark"><Shop rows={rows} light={0.13} look={look} /></div>
      <div className="rs-quiet">
        {woke.length > 0 && <div className="rs-woke" role="alert" style={{ marginTop: 0 }}><b>{woke[woke.length - 1].title}</b><span>{woke[woke.length - 1].body}</span></div>}
        <time>{clock}</time><p>You are off until {when(off.until)}.<br />{sold(off)} since you left.</p>
        <div><h2>I will wake you if</h2><ul>{WAKES.filter(k => off.wake[k]).map(k => <li key={k}>{WAKE_WORDS[k][0]}</li>)}<li>I can’t see the shop any more</li></ul>
          {(st?.alerts !== 'on' && !app) && <p style={{ fontSize: 15, lineHeight: '21px', color: '#c9c0b2', paddingBottom: 14 }}>{how}</p>}
          {bad && <p role="alert" style={{ color: '#ffb0aa', paddingBottom: 10 }}>{bad}</p>}
          <button type="button" disabled={busy} onClick={() => void home()}>{busy ? 'One moment' : 'I’m back'}</button></div>
      </div>
    </div>
  )
  if (back) { const ms = Date.parse(back.ended) - Date.parse(back.since), d = new Date(back.since), day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); return (
    <div className="sp rp rs" data-design={look.design} data-theme={look.theme}>
      {rows.length > 0 && <div className="rs-see" style={{ height: '38%', marginTop: 20 }}><Shop rows={rows} light={1} look={look} /></div>}
      <div className="rs-back"><h1>You were off for {howLong(ms)}.</h1><p>{sold(back)} while you were away. {back.woke.length ? 'I woke you ' + (back.woke.length === 1 ? 'once.' : back.woke.length + ' times.') : 'Nothing needed you.'}</p>{back.woke.length > 0 && list(back.woke)}</div>
      <div className="rs-foot">{back.sales > 0 && <button type="button" className="sp-btn" onClick={() => void shutOver(() => router.push(base + '/space/replay?day=' + day))}>Watch what you missed</button>}<button type="button" className="sp-btn plain" onClick={() => void shutOver(() => { setBack(null); void load() })}>Done</button></div>
    </div>
  ) }
  return (
    <div className="sp rp rs" data-design={look.design} data-theme={look.theme}>
      <header className="sp-top">{!framed && <button type="button" className="sp-x" aria-label="Back to the phone" onClick={() => router.push(base + '/phone')}><ChevronLeft size={22} aria-hidden="true" /></button>}<h1>Clock off</h1></header>
      {(!floor || rows.length > 0) && <div className="rs-see"><Shop rows={rows} light={light} look={look} /></div>}
      <div className="rs-body">
        {failed ? <div className="rs-say"><p>{failed}</p>{!failed.startsWith('Only') && <button type="button" className="sp-btn" style={{ marginTop: 14 }} onClick={() => void load()}>Try again</button>}</div> : <>
          <div className="rs-say" aria-live="polite"><h1>{v?.title ?? 'Looking over the shop'}</h1><p>{v?.line ?? 'A light goes out for each thing that is fine.'}</p></div>
          <ul className="rs-list">{[...all.slice(0, shown)].sort((a, b) => (done ? FIRST.indexOf(a.state) - FIRST.indexOf(b.state) : 0)).map(c => <li key={c.id} data-s={c.state}><i>{MARK[c.state]}</i><span><b>{c.title}</b><small>{c.line}</small></span>{c.href && c.state === 'look' && <button type="button" onClick={() => router.push(c.href!)}>{c.go}</button>}</li>)}</ul>
          {done && <>
            {v!.kind !== 'clear' && <button type="button" className="sp-link" style={{ padding: '0 4px' }} onClick={() => void look2()}>Look again</button>}
            <h2 id="rs-until">Off for how long</h2><div className="rs-pick" role="radiogroup" aria-labelledby="rs-until">{UNTILS.map(([k, n]) => <button type="button" key={k} role="radio" aria-checked={until === k} onClick={() => { buzz(4); setUntil(k) }}>{n}</button>)}</div>
            <h2>Wake me only if</h2><div className="rs-wake">{WAKES.map(k => <label key={k}><span><b>{WAKE_WORDS[k][0]}</b><small>{WAKE_WORDS[k][1]}</small></span><input type="checkbox" role="switch" checked={wake[k]} onChange={e => { buzz(4); setWake({ ...wake, [k]: e.target.checked }) }} /></label>)}</div>
            <p className="rs-note">Every other alert from Aria waits until you are back, except one about safety, fraud or your account. I also wake you if I can’t see the shop. {how}</p>
            {st?.alerts === 'off' && !app && !isNative() && <div style={{ paddingTop: 10 }}><PushOptIn businessId={business.id} /></div>}
          </>}
        </>}
      </div>
      {done && !failed && <div className="rs-foot">{bad && <p role="alert">{bad}</p>}<button type="button" className="sp-btn" disabled={busy} onClick={() => void go()}>{busy ? 'One moment' : v!.kind === 'clear' ? 'Clock off' : 'Clock off anyway'}</button>{!chosen.length && <p className="rs-note" style={{ padding: 0 }}>Nothing is chosen, so I will only wake you if I can’t see the shop.</p>}</div>}
    </div>
  )
}
