'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useStepUp } from '@/components/security/useStepUp'
import { saveFetch } from '@/lib/api/save-fetch'
import type { Found, Look, Removed, Who } from '@/lib/aria/privacy/person'

// M92 — one customer's data: find, see, give them a copy, remove. Nothing typed here is ever put in an address.
const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 14, padding: 16, marginBottom: 14 }
const h2: React.CSSProperties = { fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 6px' }
const sub: React.CSSProperties = { fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 18px', borderRadius: 999, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-primary)', fontWeight: 600, fontSize: 15, cursor: 'pointer' }
const main: React.CSSProperties = { ...btn, border: 0, background: '#2D5240', color: '#fff' }
const input: React.CSSProperties = { minHeight: 44, width: '100%', boxSizing: 'border-box', borderRadius: 10, border: '1px solid var(--divider)', background: 'var(--bg-input)', color: 'var(--text-primary)', padding: '0 12px', fontSize: 16 }
const WHAT = { removed: 'Removed', 'name taken off': 'Kept without the person', stays: 'Stays' } as const

export default function OneCustomerPage() {
  const [text, setText] = useState(''), [found, setFound] = useState<Found[] | null>(null), [who, setWho] = useState<Who | null>(null)
  const [list, setList] = useState<Look | null>(null), [on, setOn] = useState(false), [word, setWord] = useState('REMOVE'), [typed, setTyped] = useState('')
  const [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [note, setNote] = useState<string | null>(null), [done, setDone] = useState<Removed | null>(null)
  const { stepUpFetch, sheet } = useStepUp('This opens or removes one customer’s data. Confirm it’s you.')

  const ask = useCallback(async (body: Record<string, unknown>, guarded = false) => {
    setErr(null)
    const send = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    const r = await (guarded ? stepUpFetch('/api/customers/privacy', send) : saveFetch('/api/customers/privacy', { ...send, inline: true, alone: true })).catch(() => null)
    const j = await r?.json().catch(() => null) as Record<string, unknown> | null
    if (r?.status === 428) return null // the sign-in was closed: nothing happened
    if (!r?.ok && !(j && 'result' in j)) { setErr(String(j?.error ?? 'No connection. Try again.')); return null }
    return j
  }, [stepUpFetch])
  const open = useCallback(async (w: Who) => {
    setBusy('look'); setWho(w); setList(null); setTyped(''); setNote(null); setDone(null)
    const j = await ask({ op: 'look', who: w }); setBusy(null)
    if (j) { setList(j.look as Look); setOn(j.removal_on === true); setWord(String(j.word)) }
  }, [ask])
  // From a customer's own page: the address holds the record's number only.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), id = q.get('customer'), old = q.get('list')
    if (id) void open({ kind: 'customer', id }); else if (old) void open({ kind: 'crm', id: old })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function search(e: React.FormEvent) { e.preventDefault(); setBusy('find'); setWho(null); setList(null); setDone(null); setNote(null); const j = await ask({ op: 'find', text }); setBusy(null); if (j) setFound(j.found as Found[]) }
  async function copy() {
    setBusy('export'); setNote(null)
    const j = await ask({ op: 'export', who }, true); setBusy(null); if (!j) return
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' })); a.download = 'customer-data.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    setNote('The file is in your downloads. Check that it is really them before you send it, and read it first: a message can mention somebody else.')
  }
  async function remove() {
    setBusy('remove'); setNote(null)
    const j = await ask({ op: 'remove', who, word: typed, seen: list!.seen }, true); setBusy(null); if (!j) return
    const r = j.result as Removed; setDone(r); setTyped('')
    if (r.done) { setFound(null); setText('') }
  }

  const groups = list ? [...new Set(list.lines.map(l => l.group))] : [], going = list?.lines.some(l => l.what !== 'stays') ?? false
  return (
    <div style={{ maxWidth: 640, margin: '0 auto', padding: '16px 14px 40px' }}>
      {sheet}
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px', color: 'var(--text-primary)' }}>One customer’s data</h1>
      <p style={{ ...sub, marginBottom: 16 }}>When somebody asks what you keep about them, or asks you to remove it.</p>

      <form onSubmit={search} style={card}>
        <label htmlFor="who" style={{ ...h2, display: 'block' }}>Who is it?</label>
        <div style={{ display: 'flex', gap: 8 }}><input id="who" style={input} value={text} onChange={e => setText(e.target.value)} placeholder="Name, phone or email" autoComplete="off" /><button type="submit" style={main} disabled={busy !== null || text.trim().length < 3}>{busy === 'find' ? 'Looking…' : 'Find'}</button></div>
        {found && !list && busy !== 'look' && (found.length === 0 ? <p style={{ ...sub, marginTop: 12 }}>Nobody was found. Try the phone number or the email.</p> : (
          <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>{found.map(f => (
            <li key={JSON.stringify(f.who)} style={{ borderTop: '1px solid var(--divider)' }}>
              <button type="button" onClick={() => void open(f.who)} style={{ width: '100%', minHeight: 56, textAlign: 'left', background: 'none', border: 0, padding: '8px 0', color: 'var(--text-primary)', fontSize: 15, cursor: 'pointer', overflowWrap: 'anywhere' }}><strong>{f.name || 'No name'}</strong><br /><span style={sub}>{[f.phone, f.email, f.from].filter(Boolean).join(' · ')}</span></button>
            </li>))}</ul>))}
      </form>

      {err && <div role="alert" style={{ ...card, color: 'var(--text-primary)', borderColor: '#b91c1c' }}>{err}</div>}
      {busy === 'look' && <p role="status" style={sub}>Looking everywhere. This can take a little while…</p>}

      {done && (
        <section style={card} role="status">
          <h2 style={h2}>{done.done ? 'Removed' : 'It stopped part of the way'}</h2>
          <p style={sub}>{done.done ? `${done.removed} removed, ${done.cleaned} kept without the person. This cannot be undone.` : `It stopped at “${done.failed}”. ${done.removed} removed and ${done.cleaned} kept without the person so far. Nothing else was touched. Find them again and press Remove again to finish.`}</p>
          {done.done && done.left.lines.length > 0 && <><p style={{ ...sub, marginTop: 10, color: 'var(--text-primary)' }}>What stays, and why. You can tell them this.</p><ul style={{ ...sub, paddingLeft: 18, listStyle: 'disc', margin: '4px 0 0' }}>{done.left.lines.map((l, i) => <li key={i}>{l.label}: {l.why}</li>)}</ul></>}
        </section>
      )}

      {list && !done?.done && <>
        <section style={card}>
          <h2 style={{ ...h2, fontSize: 18, overflowWrap: 'anywhere' }}>{list.name || list.phone || list.email}</h2>
          <p style={{ ...sub, overflowWrap: 'anywhere' }}>{[list.phone, list.email].filter(Boolean).join(' · ') || 'No phone number or email'}</p>
          {list.notes.map(n => <p key={n} style={{ ...sub, marginTop: 8 }}>{n}</p>)}
          <button type="button" style={{ ...btn, marginTop: 12 }} disabled={busy !== null} onClick={() => void copy()}>{busy === 'export' ? 'Making it…' : 'Make a copy for them'}</button>
          {note && <p role="status" style={{ ...sub, marginTop: 10, color: 'var(--text-primary)' }}>{note}</p>}
        </section>

        {list.holds.length > 0 && <section style={{ ...card, borderColor: '#B7791F' }}><h2 style={h2}>Money is still open</h2>{list.holds.map(h => <p key={h} style={{ ...sub, color: 'var(--text-primary)' }}>{h}</p>)}<p style={{ ...sub, marginTop: 6 }}>Their name and contact details stay until this is settled. The rest can go now.</p></section>}

        <section style={card}>
          <h2 style={h2}>What you keep, and what removing does</h2>
          {list.lines.length === 0 && <p style={sub}>Nothing is kept about them.</p>}
          {groups.map(g => (
            <div key={g} style={{ marginTop: 14 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 2px' }}>{g}</h3>
              {list.lines.filter(l => l.group === g).map((l, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: '1px solid var(--divider)', fontSize: 14, lineHeight: 1.45 }}>
                  <span style={{ color: 'var(--text-primary)', minWidth: 0 }}>{l.label}{l.count > 1 ? ` (${l.count})` : ''}{l.why && <><br /><span style={{ color: 'var(--text-secondary)' }}>{l.why}</span></>}</span>
                  <span style={{ flexShrink: 0, maxWidth: '38%', textAlign: 'right', fontWeight: l.what === 'stays' ? 700 : 400, color: l.what === 'stays' ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{WHAT[l.what]}</span>
                </div>))}
            </div>))}
          <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', margin: '18px 0 4px' }}>Not reached from here</h3>
          <ul style={{ ...sub, paddingLeft: 18, listStyle: 'disc', margin: 0 }}>{list.not_reached.map(n => <li key={n}>{n}</li>)}</ul>
        </section>

        {going && <section style={card}>
          <h2 style={h2}>Remove this person</h2>
          {!on ? <p style={sub}>Removing is not switched on yet. This list shows what it would do. Nothing is changed.</p> : <>
            <p style={{ ...sub, color: 'var(--text-primary)' }}><strong>This cannot be undone.</strong> Make the copy first if they want one. You will be asked to sign in again.</p>
            <label htmlFor="word" style={{ ...sub, display: 'block', margin: '12px 0 6px' }}>Type {word} to go on</label>
            <input id="word" style={input} value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" />
            <button type="button" style={{ ...main, marginTop: 12, width: '100%', background: '#9B2C2C', opacity: typed.trim() === word ? 1 : 0.5 }} disabled={busy !== null || typed.trim() !== word} onClick={() => void remove()}>{busy === 'remove' ? 'Removing…' : 'Remove, for good'}</button>
          </>}
        </section>}
      </>}
      <p style={sub}><Link href="/dashboard/settings/capabilities" style={{ color: 'inherit', display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>How long Aria keeps things</Link></p>
    </div>
  )
}
