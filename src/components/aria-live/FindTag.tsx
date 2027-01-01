'use client'
/** ARIA-LIVE-1 — the card Aria holds up beside a row: what she found, and the fix. Never covers the page, never takes the focus. */
import { useEffect, useState, type CSSProperties } from 'react'
import type { Find, Fix } from '@/lib/aria-live/find-types'
import { draftFix, runFix } from '@/lib/aria-live/fix-run'

export default function FindTag({ find, left, small, onGrow, style, away, onShow, onWork, onDone, onLater, onScene, onOpen }: {
  find: Find; /** How many more she has. */ left: number; /** One line only, until it is tapped. */ small: boolean; onGrow: () => void; style?: CSSProperties; /** The row is further down the page. */ away: boolean; onShow: () => void
  onWork: () => void; onDone: (ok: boolean, words: string) => void; onLater: () => void; onScene: (job: 'stock' | 'shift' | 'price', id?: string) => void; onOpen: (href: string, name: string) => void
}) {
  const ask = find.fixes.find(f => f.type === 'ask'), [value, setValue] = useState(ask?.type === 'ask' ? ask.value : ''), [busy, setBusy] = useState(false), [words, setWords] = useState(''), [draft, setDraft] = useState<string | null>(null)
  useEffect(() => { setValue(ask?.type === 'ask' ? ask.value : ''); setWords(''); setDraft(null); setBusy(false) }, [find.id]) // eslint-disable-line react-hooks/exhaustive-deps
  async function go(f: Fix) {
    if (busy) return
    if (f.type === 'scene') return onScene(f.job, f.id)
    if (f.type === 'open') return onOpen(f.href, f.label)
    if (f.type === 'call') { window.location.href = 'tel:' + f.tel.replace(/[^\d+]/g, ''); return }
    setBusy(true); setWords(''); onWork()
    if (f.type === 'write' && draft === null) { const d = await draftFix(f); setBusy(false); if (d.ok) setDraft(d.words); else setWords(d.words); onDone(false, ''); return }
    const r = await runFix(f, f.type === 'write' ? draft ?? '' : value)
    if (!r.ok) { setBusy(false); setWords(r.words) }
    onDone(r.ok, r.words)
  }
  if (small) return <button className="al-tag small" style={style} onClick={onGrow} aria-label={'Aria found something: ' + find.title}>{find.title}<span>Sort it</span></button>
  const tells = find.fixes.flatMap(f => (f.type === 'tap' && f.tells ? [f.tells] : []))[0]
  return <section className="al-tag" style={style} aria-label="Aria found something">
    <p className="t">{find.title}</p><p>{find.why}</p>
    {ask?.type === 'ask' && <label>{ask.ask}<input type={ask.input === 'time' ? 'time' : 'text'} inputMode={ask.input === 'money' ? 'decimal' : undefined} placeholder={ask.input === 'money' ? '0.00' : undefined} value={value} onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void go(ask) }} /></label>}
    {draft !== null && <label>Change anything you like<textarea rows={5} value={draft} onChange={e => setDraft(e.target.value)} /></label>}
    {words && <p role="status" className="no">{words}</p>}
    <div className="row">{find.fixes.map((f, i) => <button key={i} className={i ? '' : 'hot'} disabled={busy} onClick={() => void go(f)}>{busy && !i ? 'One moment…' : f.type === 'write' && draft !== null ? 'Save the reply' : f.label}</button>)}</div>
    {tells && <p className="s">{tells}</p>}
    <div className="ft"><button className="link" onClick={onLater}>Not today</button>{away && <button className="link" onClick={onShow}>Show me where</button>}{left > 0 && <span>{left} more</span>}</div>
  </section>
}
