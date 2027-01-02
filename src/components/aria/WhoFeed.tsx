'use client'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useReader } from '@/lib/query/use-read'
import type { Feed, Item, State } from '@/lib/aria/who-feed'

/** G3 + M11P3 — who is doing what right now, who is waiting for whom, and one button that stops everything Aria does by herself. */
const ink = 'var(--text-primary, #E8EDE7)', soft = 'var(--text-secondary, #A8B5A8)', line = '1px solid var(--divider, rgba(232,237,231,.16))'
const btn: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 12, fontSize: 15, fontWeight: 600, border: line, background: 'transparent', color: ink, cursor: 'pointer' }
const GROUPS: Array<[State[], string, string]> = [
  [['you'], 'Waiting for you', 'Nothing is waiting for you.'], [['working'], 'Aria is working on', 'Aria is not working on anything right now.'],
  [['team'], 'Your team today', 'No jobs on today’s shifts.'], [['next'], 'Set to run later', ''], [['done', 'stopped'], 'Finished today', 'Nothing finished yet today.'],
]
const clock = (at: string | null, today: string) => {
  if (!at) return ''
  const h = Number(at.slice(11, 13)), t = `${h % 12 || 12}:${at.slice(14, 16)} ${h < 12 ? 'am' : 'pm'}`
  return at.slice(0, 10) === today ? t : `${Number(at.slice(8, 10))}/${Number(at.slice(5, 7))}, ${t}`
}
const SHORT = 6

function Row({ i, today }: { i: Item; today: string }) {
  return (
    <li style={{ padding: '12px 0', borderTop: line }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ fontSize: 15, lineHeight: 1.4, overflowWrap: 'anywhere', minWidth: 0 }}>{i.state === 'you' && i.href ? <Link href={i.href} style={{ color: 'inherit' }}>{i.what}</Link> : i.what}</span>
        <span style={{ fontSize: 13, color: soft, whiteSpace: 'nowrap' }}>{clock(i.at, today)}</span>
      </div>
      <p style={{ margin: '2px 0 0', fontSize: 14, color: soft, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{i.from && i.from !== i.who ? `${i.from} → ${i.who}` : i.who}. {i.now}{/[.…]$/.test(i.now) ? '' : '.'}</p>
    </li>
  )
}

export default function WhoFeed() {
  const [feed, setFeed] = useState<Feed | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [sure, setSure] = useState(false), [all, setAll] = useState<string[]>([])
  const read = useReader()
  const load = useCallback(async () => {
    try { const j = await read<Feed>('/api/aria/who', { fresh: true }); setFeed(j); setError(null) } catch (e) { setError((e as Error).message || 'This could not be read. Check your internet.') }
  }, [read])
  useEffect(() => { void load() }, [load])
  const going = (feed?.counts.working ?? 0) > 0
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void load() }, going ? 5_000 : 30_000); return () => clearInterval(t) }, [going, load])
  const press = async (action: 'stop' | 'start') => {
    setBusy(true); setError(null)
    const r = await saveFetch('/api/aria/who', { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }).catch(() => null), j = await r?.json().catch(() => null) as (Feed & { error?: string }) | null
    if (r?.ok && j) { setFeed(j); setSure(false) } else setError(j?.error ?? (action === 'stop' ? 'No connection. Nothing was stopped.' : 'No connection. Everything is still stopped.'))
    setBusy(false)
  }
  if (!feed) return error ? <p role="alert" style={{ fontSize: 15 }}>{error} <button style={{ ...btn, marginLeft: 8 }} onClick={() => void load()}>Try again</button></p> : <p style={{ fontSize: 15, color: soft }}>Reading who is doing what…</p>
  const today = feed.read_at.slice(0, 10), rep = feed.stopped?.report
  return (
    <div style={{ color: ink }}>
      {feed.stopped ? (
        <section aria-live="polite" style={{ border: line, borderRadius: 14, padding: 16, marginBottom: 24 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>You stopped everything at {clock(feed.stopped.at, today)}</h2>
          <p style={{ margin: '6px 0 0', fontSize: 15, lineHeight: 1.5 }}>Aria does nothing by herself until you start her again. The till, bookings, orders and alerts carry on.</p>
          {rep && <ul style={{ margin: '12px 0 0', paddingLeft: 20, fontSize: 15, lineHeight: 1.6 }}>
            {rep.jobs.length === 0 && !rep.not_read.includes('the jobs that were running') && <li>No job was running.</li>}
            {rep.jobs.map((j, n) => <li key={n}>Stopped “{j.title}”{j.got_to ? `, which was at: ${j.got_to}` : ''}. {j.steps_done ? `${j.steps_done} of ${j.steps} steps were already done.` : 'Nothing was finished yet.'}</li>)}
            {rep.waiting_texts > 0 && <li>{rep.waiting_texts} {rep.waiting_texts === 1 ? 'text was' : 'texts were'} waiting to go and {rep.waiting_texts === 1 ? 'is' : 'are'} held.</li>}
            {rep.held_posts > 0 && <li>{rep.held_posts} {rep.held_posts === 1 ? 'post is' : 'posts are'} held. One that ends up more than a day late is not sent.</li>}
            {rep.not_read.length > 0 && <li>Not known, because it could not be read: {rep.not_read.join(', ')}.</li>}
          </ul>}
          {rep && <><h3 style={{ margin: '14px 0 0', fontSize: 15, fontWeight: 600 }}>Already happened today</h3>
            {rep.done_today.length ? <ul style={{ margin: '4px 0 0', paddingLeft: 20, fontSize: 15, lineHeight: 1.6 }}>{rep.done_today.map((d, n) => <li key={n}>{d.what}, {clock(d.at, today)}</li>)}{rep.done_more > 0 && <li>And {rep.done_more} more.</li>}</ul> : <p style={{ margin: '4px 0 0', fontSize: 15, color: soft }}>{rep.not_read.includes('what was done today') ? 'This could not be read.' : 'Nothing that Aria carried out.'}</p>}</>}
          <button style={{ ...btn, marginTop: 16, background: '#2D5240', color: '#fff', borderColor: '#2D5240' }} disabled={busy} onClick={() => void press('start')}>{busy ? 'Starting…' : 'Start again'}</button>
        </section>
      ) : sure ? (
        <section style={{ border: line, borderRadius: 14, padding: 16, marginBottom: 24 }}>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>This ends the jobs Aria is doing now and holds every agent, timed job, text and post until you start her again. What has already gone out cannot be taken back.</p>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button style={{ ...btn, background: '#B3261E', borderColor: '#B3261E', color: '#fff' }} disabled={busy} onClick={() => void press('stop')}>{busy ? 'Stopping…' : 'Yes, stop everything'}</button>
            <button style={btn} disabled={busy} onClick={() => setSure(false)}>Keep going</button>
          </div>
        </section>
      ) : <button style={{ ...btn, marginBottom: 24 }} onClick={() => setSure(true)}>Stop everything</button>}
      {error && <p role="alert" style={{ fontSize: 15, margin: '0 0 16px' }}>{error}</p>}
      {feed.not_read.length > 0 && <p role="status" style={{ fontSize: 14, color: soft, margin: '0 0 16px' }}>Could not be read just now: {feed.not_read.join(', ')}. What you see may not be all of it.</p>}
      {GROUPS.map(([states, title, none]) => {
        const rows = feed.items.filter(i => states.includes(i.state)), open = all.includes(title)
        if (!rows.length && !none) return null
        return (
          <section key={title} style={{ marginBottom: 24 }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 600 }}>{title}{rows.length ? `, ${rows.length}` : ''}</h2>
            {rows.length ? <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{(open ? rows : rows.slice(0, SHORT)).map(i => <Row key={i.id} i={i} today={today} />)}</ul> : <p style={{ margin: 0, fontSize: 15, color: soft }}>{none}</p>}
            {rows.length > SHORT && !open && <button style={{ ...btn, marginTop: 8 }} onClick={() => setAll(a => [...a, title])}>Show all {rows.length}</button>}
          </section>
        )
      })}
    </div>
  )
}
