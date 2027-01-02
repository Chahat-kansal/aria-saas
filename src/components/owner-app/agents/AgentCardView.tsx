'use client'
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useReader } from '@/lib/query/use-read'
import { INK, SUBTEXT, BORDER } from '@/app/owner/theme'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { AgentCard } from '@/lib/aria/agents/card'

interface Detail {
  runs: Array<{ at: string; ok: boolean; run: { cost_cents: number | null; output_id?: string | null; note?: string | null; started_by?: string; stopped_by_limit?: boolean } | null }>
  spent: { cents: number; unknown: number; runs: number }
  versions: Array<{ v: number; at: string; by: string; what: string; when: string; cap_cents: number | null }>
}
const DAYS: Array<[string, string]> = [['daily', 'Every day'], ['weekdays', 'Weekdays'], ['mon', 'Mondays'], ['tue', 'Tuesdays'], ['wed', 'Wednesdays'], ['thu', 'Thursdays'], ['fri', 'Fridays'], ['sat', 'Saturdays'], ['sun', 'Sundays']]
const EVENTS: Array<[string, string]> = [['on_low_stock', 'When something runs low'], ['on_new_review', 'When a new review comes in'], ['on_missed_clock_in', 'When someone has not clocked in'], ['on_supplier_bill', 'When a supplier bill arrives']]
/** "mon_07:00" is a day and a time; "on_new_review" and "quarterly" have no time. */
const splitStart = (s: string | null) => { const m = (s ?? '').match(/^(.+)_(\d{2}:\d{2})$/); return m ? { on: m[1], time: m[2] } : { on: s ?? 'daily', time: '' } }
const joinStart = (s: { on: string; time: string }) => (/^on_|^quarterly$/.test(s.on) ? s.on : s.on + '_' + (s.time || '07:00'))
export const agentBtn: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 999, border: '1px solid ' + BORDER, background: '#fff', color: INK, fontSize: 14, fontWeight: 600, cursor: 'pointer' }
const box: React.CSSProperties = { minHeight: 44, boxSizing: 'border-box', padding: '0 12px', borderRadius: 12, border: '1px solid ' + BORDER, fontSize: 16, color: INK, background: '#fff' }
const head: React.CSSProperties = { fontWeight: 600, fontSize: 14, color: INK, margin: '20px 0 6px' }
const small: React.CSSProperties = { fontSize: 13, color: SUBTEXT, lineHeight: 1.5 }
const usd = (c: number) => 'US$' + ((Number(c) || 0) / 100).toFixed(2)
const day = (iso: string) => (iso && !isNaN(Date.parse(iso)) ? new Date(iso).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'When it was set up')

export function AgentCardView({ agent, businessId, onChanged }: { agent: AgentCard; businessId: string; onChanged: () => Promise<void> | void }) {
  const [open, setOpen] = useState(false), [d, setD] = useState<Detail | null>(null)
  const [busy, setBusy] = useState(false), [bad, setBad] = useState<string | null>(null)
  const [practice, setPractice] = useState<{ text: string; real: boolean } | null>(null)
  const [cap, setCap] = useState(agent.cap_cents ? (agent.cap_cents / 100).toFixed(2) : ''), [start, setStart] = useState(() => splitStart(agent.schedule))
  const url = '/api/owner/agents/' + agent.id

  const call = useCallback(async (init: RequestInit) => {
    const res = await saveFetch(url, { ...init, inline: true })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(j.error || 'That did not work. Try again.')
    return j
  }, [url])
  const ask = useReader()
  const read = useCallback(async () => { try { setD(await ask<Detail>(url + '?business_id=' + businessId, { fresh: true })) } catch (e) { setBad((e as Error).message) } }, [ask, url, businessId])
  useEffect(() => { if (open && !d) void read() }, [open, d, read])
  useEffect(() => { setCap(agent.cap_cents ? (agent.cap_cents / 100).toFixed(2) : ''); setStart(splitStart(agent.schedule)) }, [agent.cap_cents, agent.schedule])

  async function send(method: 'PATCH' | 'POST', body: Record<string, unknown>) {
    setBusy(true); setBad(null)
    try {
      const j = await call({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, ...body }) })
      if (method === 'POST') setPractice(j.practice)
      else { await onChanged(); if (open) await read() }
    } catch (e) { setBad((e as Error).message) }
    setBusy(false)
  }
  const capCents = Math.round(Number(cap) * 100)
  const capOk = cap.trim() === '' ? agent.cap_cents !== null : Number.isFinite(capCents) && capCents >= 10 && capCents <= 50000 && capCents !== agent.cap_cents

  return (
    <div style={{ background: '#fff', border: '1px solid ' + BORDER, borderRadius: 12, padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 15, color: INK, overflowWrap: 'anywhere' }}>{agent.title}</div>
          <div style={small}>{agent.enabled ? agent.when : 'Off. ' + agent.when + ' when it is on.'}</div>
        </div>
        <button type="button" role="switch" aria-checked={agent.enabled} aria-label={agent.title + ' is ' + (agent.enabled ? 'on' : 'off')} disabled={busy} onClick={() => void send('PATCH', { enabled: !agent.enabled })} style={{ ...agentBtn, flexShrink: 0 }}>{agent.enabled ? 'Turn off' : 'Turn on'}</button>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button type="button" style={agentBtn} disabled={busy} onClick={() => void send('POST', {})}>Practice run</button>
        <button type="button" style={agentBtn} aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? 'Close' : 'History and settings'}</button>
      </div>
      {bad && <div role="alert" style={{ marginTop: 10, fontSize: 13, color: '#b91c1c' }}>{bad}</div>}
      {practice && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid ' + BORDER }}>
          <div style={small}>Practice only. Nothing was saved, sent or changed.</div>
          <div style={{ marginTop: 8, fontSize: 14, color: INK, overflowX: 'auto', lineHeight: 1.5 }}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ td: p => <td style={{ padding: '6px 12px 6px 0', borderTop: '1px solid ' + BORDER }}>{p.children}</td>, th: p => <th style={{ padding: '6px 12px 6px 0', textAlign: 'left', fontWeight: 600 }}>{p.children}</th> }}>{practice.text.replace(/([^\n|])\n(?![\n|])/g, '$1  \n')}</ReactMarkdown>
          </div>
          <button type="button" style={{ ...agentBtn, marginTop: 8 }} onClick={() => setPractice(null)}>Hide</button>
        </div>
      )}
      {open && !d && !bad && <div style={{ ...small, marginTop: 12 }}>Loading.</div>}
      {open && d && (
        <div>
          <div style={head}>What it did</div>
          {d.runs.length === 0 && <div style={small}>It has not run yet.</div>}
          {d.runs.map((r, i) => (
            <div key={i} style={{ padding: '8px 0', borderTop: i ? '1px solid ' + BORDER : undefined }}>
              <div style={{ fontSize: 14, color: INK, overflowWrap: 'anywhere' }}>{r.run?.note || (r.ok ? 'Finished.' : 'Did not finish.')}</div>
              <div style={small}>
                {day(r.at)}{r.run?.started_by && r.run.started_by !== 'its time' ? ' · because ' + r.run.started_by : ''}{r.run ? ' · ' + (r.run.cost_cents === null ? 'cost not known' : r.run.cost_cents === 0 ? 'no AI cost' : r.run.cost_cents < 1 ? 'less than one US cent' : usd(r.run.cost_cents)) : ''}
                {r.run?.output_id && <> · <a href={'/dashboard/ask-aria?made=' + r.run.output_id} style={{ color: INK, display: 'inline-block', padding: '12px 0' }}>Open the result</a></>}
              </div>
            </div>
          ))}

          <div style={head}>Spending limit</div>
          <div style={small}>
            {agent.free ? 'This agent only reads your own records, so it has no AI cost.' : (d.spent.unknown > 0 ? 'Part of this month’s cost is not known.' : 'This month so far: ' + usd(d.spent.cents) + '.')}
            {' '}At the limit it stops until next month. An answer already being written is finished, so it can end slightly over.
          </div>
          <form style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }} onSubmit={e => { e.preventDefault(); void send('PATCH', { cap_cents: cap.trim() === '' ? null : capCents }) }}>
            <label style={{ ...small, flexShrink: 0 }} htmlFor={'cap-' + agent.id}>US$ a month</label>
            <input id={'cap-' + agent.id} inputMode="decimal" value={cap} placeholder="No limit" onChange={e => setCap(e.target.value)} style={{ ...box, flex: 1, minWidth: 0 }} />
            <button type="submit" style={agentBtn} disabled={busy || !capOk}>Save</button>
          </form>

          <div style={head}>When it starts</div>
          <form style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} onSubmit={e => { e.preventDefault(); void send('PATCH', { schedule: joinStart(start) }) }}>
            <select aria-label="When it starts" value={start.on} onChange={e => setStart(s => ({ on: e.target.value, time: s.time }))} style={{ ...box, flex: '1 1 180px', minWidth: 0 }}>
              {![...DAYS, ...EVENTS].some(([v]) => v === start.on) && <option value={start.on}>{agent.when}</option>}
              {DAYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              {EVENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {!/^on_|^quarterly$/.test(start.on) && <input type="time" aria-label="Time it starts" value={start.time || '07:00'} onChange={e => setStart(s => ({ ...s, time: e.target.value }))} style={{ ...box, flex: '0 1 130px', minWidth: 0 }} />}
            <button type="submit" style={agentBtn} disabled={busy || joinStart(start) === agent.schedule || start.on === 'quarterly'}>Save</button>
          </form>
          {start.on.startsWith('on_') && <div style={{ ...small, marginTop: 6 }}>Aria looks once an hour. What was already there when you chose this does not count.</div>}

          <div style={head}>What it knows and may use</div>
          <div style={{ ...small, color: INK, overflowWrap: 'anywhere' }}>{agent.knows.told}</div>
          <div style={{ ...small, marginTop: 8 }}>It may look at:</div>
          <ul style={{ ...small, margin: '2px 0 0', paddingLeft: 18 }}>{agent.knows.reads.map(r => <li key={r}>{r}</li>)}</ul>
          <div style={{ ...small, marginTop: 8 }}>It may make:</div>
          <ul style={{ ...small, margin: '2px 0 0', paddingLeft: 18 }}>{agent.knows.makes.map(r => <li key={r}>{r}</li>)}</ul>
          <div style={{ ...small, marginTop: 8 }}>{agent.knows.never}</div>

          <div style={head}>Versions</div>
          {d.versions.map((v, i) => (
            <div key={v.v} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', padding: '6px 0', borderTop: i ? '1px solid ' + BORDER : undefined }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, color: INK, overflowWrap: 'anywhere' }}>{v.what}</div>
                <div style={small}>{day(v.at)} · {v.when} · {v.cap_cents ? 'limit ' + usd(v.cap_cents) : 'no limit'}</div>
              </div>
              {i === 0 ? <span style={{ ...small, flexShrink: 0 }}>Now</span> : <button type="button" style={{ ...agentBtn, flexShrink: 0 }} disabled={busy} onClick={() => void send('PATCH', { back_to: v.v })}>Go back</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
