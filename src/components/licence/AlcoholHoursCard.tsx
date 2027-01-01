'use client'
/** M224 — the hours the licence allows alcohol, on the compliance page. Not there at all for a shop that sells none. */
import { useState, type CSSProperties } from 'react'
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { clock, type AlcoholHours, type Span } from '@/lib/licence/alcohol'

const C = { card: 'var(--bg-surface)', text: 'var(--text-primary)', muted: 'var(--text-secondary)', line: 'var(--divider, rgba(127,140,132,.28))' }
const btn = (main = false): CSSProperties => ({ minHeight: 44, padding: '0 16px', borderRadius: 10, border: '1px solid ' + (main ? '#2D5240' : C.line), background: main ? '#2D5240' : 'transparent', color: main ? '#fff' : C.text, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' })
const time: CSSProperties = { minHeight: 44, width: 118, boxSizing: 'border-box', padding: '6px 8px', borderRadius: 10, border: '1px solid ' + C.line, background: 'var(--bg-elevated, transparent)', color: C.text, fontSize: 16, fontFamily: 'inherit' }
const DAYS = [[1, 'Monday'], [2, 'Tuesday'], [3, 'Wednesday'], [4, 'Thursday'], [5, 'Friday'], [6, 'Saturday'], [0, 'Sunday']] as const
/** Nothing is filled in for them: the hours are on their licence, and a wrong guess here is a breach. */
type Draft = { mode: 'warn' | 'stop'; days: Array<{ none: boolean; open: string; close: string }>; dates: Array<{ date: string; none: boolean; open: string; close: string }> }
const toDraft = (h: AlcoholHours | null): Draft => ({
  mode: h?.mode ?? 'warn',
  days: Array.from({ length: 7 }, (_, i) => { const s = h?.days[i]; return { none: !!h && s === null, open: s?.open ?? '', close: s?.close ?? '' } }),
  dates: Object.entries(h?.dates ?? {}).sort().map(([date, s]) => ({ date, none: s === null, open: s?.open ?? '', close: s?.close ?? '' })),
})
const words = (s: Span) => (s ? `${clock(s.open)} to ${clock(s.close)}` : 'No alcohol')

export function AlcoholHoursCard() {
  const { data: d, reload } = useRead<{ hours: AlcoholHours | null; now: string | null; items: string[] }>('/api/compliance/alcohol-hours', { what: 'your alcohol hours' })
  const [draft, setDraft] = useState<Draft | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  if (!d || (!d.hours && !d.items.length)) return null
  const put = async (hours: unknown) => {
    setBusy(true); setErr('')
    const r = await saveFetch('/api/compliance/alcohol-hours', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hours }) })
    setBusy(false)
    if (r.ok) { setDraft(null); await reload() }
  }
  const save = () => {
    const bad = draft!.days.some(x => !x.none && (!x.open || !x.close)) || draft!.dates.some(x => !x.date || (!x.none && (!x.open || !x.close)))
    if (bad) { setErr('Give every day a start and an end, or tick no alcohol.'); return }
    if (draft!.days.every(x => x.none)) { setErr('Every day says no alcohol. Give at least one day its hours.'); return }
    const s = (x: { none: boolean; open: string; close: string }): Span => (x.none ? null : { open: x.open, close: x.close })
    void put({ mode: draft!.mode, days: draft!.days.map(s), dates: Object.fromEntries(draft!.dates.map(x => [x.date, s(x)])) })
  }
  const line = (label: React.ReactNode, x: { none: boolean; open: string; close: string }, set: (p: Partial<typeof x>) => void, name: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 0', borderTop: '1px solid ' + C.line }}>
      <div style={{ flex: '1 1 100px', fontSize: 15, fontWeight: 600 }}>{label}</div>
      {!x.none && <><input type="time" aria-label={name + ' from'} value={x.open} onChange={e => set({ open: e.target.value })} style={time} /><span style={{ fontSize: 14 }}>to</span><input type="time" aria-label={name + ' to'} value={x.close} onChange={e => set({ close: e.target.value })} style={time} /></>}
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44, fontSize: 14, cursor: 'pointer' }}><input type="checkbox" checked={x.none} onChange={e => set({ none: e.target.checked })} style={{ width: 20, height: 20 }} />No alcohol</label>
    </div>
  )
  return (
    <section aria-label="Alcohol hours" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 16, padding: '18px 20px', marginBottom: 24, color: C.text }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Hours you can sell alcohol</h2>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Link href="/dashboard/compliance/refused" style={btn()}>Refused sales</Link>
          {!draft && <button type="button" onClick={() => { setErr(''); setDraft(toDraft(d.hours)) }} style={btn(!d.hours)}>{d.hours ? 'Change' : 'Set the hours'}</button>}
        </div>
      </div>
      {!draft && !d.hours && <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.5, color: C.muted }}>Not set, so the till and online orders sell alcohol at any time. Copy the hours from your licence.</p>}
      {!draft && d.hours && (
        <>
          <p style={{ margin: '8px 0 10px', fontSize: 14.5, lineHeight: 1.5, color: C.muted }}>{d.now ?? 'Alcohol can be sold now.'} Outside these hours the till {d.hours.mode === 'stop' ? 'does not sell it' : 'asks before it sells it'}, and it cannot be ordered online.</p>
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'minmax(90px, auto) 1fr', gap: '4px 16px', fontSize: 14.5 }}>
            {DAYS.map(([i, name]) => <div key={i} style={{ display: 'contents' }}><dt style={{ color: C.muted }}>{name}</dt><dd style={{ margin: 0 }}>{words(d.hours!.days[i])}</dd></div>)}
            {Object.entries(d.hours.dates).sort().map(([k, s]) => <div key={k} style={{ display: 'contents' }}><dt style={{ color: C.muted }}>{new Date(k + 'T12:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</dt><dd style={{ margin: 0 }}>{words(s)}</dd></div>)}
          </dl>
        </>
      )}
      {draft && (
        <div style={{ marginTop: 12 }}>
          {DAYS.map(([i, name]) => <div key={i}>{line(name, draft.days[i], p => setDraft({ ...draft, days: draft.days.map((x, k) => (k === i ? { ...x, ...p } : x)) }), name)}</div>)}
          <p style={{ margin: '8px 0', fontSize: 14, color: C.muted, lineHeight: 1.5 }}>An end time earlier than the start is after midnight, so 10:00 to 01:00 runs into the next morning.</p>
          <button type="button" onClick={() => { const m = draft.days[1]; setDraft({ ...draft, days: draft.days.map(() => ({ ...m })) }) }} style={btn()}>Use Monday for every day</button>
          <h3 style={{ margin: '18px 0 4px', fontSize: 15 }}>Days that are different</h3>
          <p style={{ margin: '0 0 6px', fontSize: 14, color: C.muted }}>Good Friday, Anzac Day or Christmas Day, if your licence says so.</p>
          {draft.dates.map((x, k) => <div key={k}>{line(<input type="date" aria-label="Date" value={x.date} onChange={e => setDraft({ ...draft, dates: draft.dates.map((y, n) => (n === k ? { ...y, date: e.target.value } : y)) })} style={{ ...time, width: 160 }} />, x, p => setDraft({ ...draft, dates: draft.dates.map((y, n) => (n === k ? { ...y, ...p } : y)) }), 'That day')}<button type="button" onClick={() => setDraft({ ...draft, dates: draft.dates.filter((_, n) => n !== k) })} style={{ ...btn(), marginBottom: 8 }}>Take this day off</button></div>)}
          <button type="button" onClick={() => setDraft({ ...draft, dates: [...draft.dates, { date: '', none: true, open: '', close: '' }] })} style={btn()}>Add a day</button>
          <h3 style={{ margin: '18px 0 6px', fontSize: 15 }}>At the till, outside these hours</h3>
          <div role="radiogroup" aria-label="At the till, outside these hours" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {([['warn', 'Ask before selling'], ['stop', 'Do not sell it']] as const).map(([m, t]) => <button key={m} type="button" role="radio" aria-checked={draft.mode === m} onClick={() => setDraft({ ...draft, mode: m })} style={btn(draft.mode === m)}>{t}</button>)}
          </div>
          {d.items.length > 0 && <details style={{ marginTop: 16, fontSize: 14.5, lineHeight: 1.5 }}><summary style={{ cursor: 'pointer', minHeight: 32 }}>This covers {d.items.length} {d.items.length === 1 ? 'item' : 'items'}</summary><p style={{ margin: '6px 0 0', color: C.muted }}>{d.items.join(', ')}. Is one of them not alcohol? Untick 18+ on it, or put “alcohol free” in its name.</p></details>}
          {err && <p role="alert" style={{ margin: '12px 0 0', fontSize: 14.5, color: '#EF4444' }}>{err}</p>}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
            <button type="button" disabled={busy} onClick={save} style={btn(true)}>{busy ? 'Saving…' : 'Save the hours'}</button>
            <button type="button" disabled={busy} onClick={() => setDraft(null)} style={btn()}>Cancel</button>
            {d.hours && <button type="button" disabled={busy} onClick={() => { if (confirm('Take the hours off? Alcohol can then be sold at any time.')) void put(null) }} style={btn()}>Take the hours off</button>}
          </div>
        </div>
      )}
    </section>
  )
}
