'use client'
import { saveFetch } from '@/lib/api/save-fetch'
import { useReader } from '@/lib/query/use-read'
import { useCallback, useEffect, useState } from 'react'

/** M148 — labels on a customer that stop by themselves on a date. Ending one keeps it under "Before". */
interface L { id: string; name: string; until: string | null }
const grey = 'var(--text-secondary, #A8B5A8)'
const box: React.CSSProperties = { minHeight: 44, boxSizing: 'border-box', padding: '0 12px', borderRadius: 8, fontSize: 16, background: 'var(--bg-surface, #0E1812)', border: '1px solid rgba(127,184,151,0.2)', color: 'var(--text-primary)', minWidth: 0 }
const day = (s: string) => new Date(s).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })

export function CustomerLabels({ customerId }: { customerId: string }) {
  const [labels, setLabels] = useState<L[] | null>(null), [past, setPast] = useState<L[]>([]), [bad, setBad] = useState<string | null>(null)
  const [name, setName] = useState(''), [until, setUntil] = useState(''), [busy, setBusy] = useState(false)
  const read = useReader()
  const url = '/api/customers/' + customerId + '/labels'
  const call = useCallback(async (u: string, init: RequestInit) => {
    const r = await saveFetch(u, { ...init, inline: true }), j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'That did not work. Try again.')
    return j
  }, [])
  const load = useCallback(async () => { try { const j = await read<{ labels: L[]; past: L[] }>(url, { fresh: true }); setLabels(j.labels); setPast(j.past); setBad(null) } catch { setBad('Labels could not be read just now.') } }, [read, url])
  useEffect(() => { void load() }, [load])
  async function change(work: () => Promise<unknown>) {
    setBusy(true); setBad(null)
    try { await work(); await load() } catch (e) { setBad((e as Error).message) }
    setBusy(false)
  }
  return (
    <div className="rounded-xl p-4 space-y-3" style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
      <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: grey }}>Labels with an end date</p>
      {labels?.length === 0 && <p className="text-sm" style={{ color: grey, margin: 0 }}>None. Use one for something true for a while, like a trial account.</p>}
      {labels?.map(l => (
        <div key={l.id} className="flex items-center justify-between gap-3">
          <span className="text-sm" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{l.name}<span style={{ display: 'block', color: grey, fontSize: 13 }}>{l.until ? 'Until ' + day(l.until) : 'No end date'}</span></span>
          <button type="button" disabled={busy} onClick={() => void change(() => call(url + '?label=' + l.id, { method: 'DELETE' }))} aria-label={'End ' + l.name} className="text-sm px-3 rounded-lg" style={{ minHeight: 44, border: '1px solid rgba(127,184,151,0.2)', flexShrink: 0 }}>End now</button>
        </div>
      ))}
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); void change(async () => { await call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, until: until || null }) }); setName(''); setUntil('') }) }}>
        <input value={name} onChange={e => setName(e.target.value)} maxLength={40} placeholder="Label" aria-label="Label" style={{ ...box, flex: '1 1 130px' }} />
        <input type="date" value={until} onChange={e => setUntil(e.target.value)} aria-label="Until" style={{ ...box, flex: '1 1 130px' }} />
        <button type="submit" disabled={busy || !name.trim()} className="text-sm px-4 rounded-lg disabled:opacity-50" style={{ minHeight: 44, background: '#2D5240', color: '#fff' }}>Add</button>
      </form>
      {bad && <p role="alert" className="text-sm" style={{ color: '#F87171', margin: 0 }}>{bad}</p>}
      {past.length > 0 && <details className="text-sm" style={{ color: grey }}><summary style={{ cursor: 'pointer', padding: '10px 0' }}>Before ({past.length})</summary>{past.map(l => <div key={l.id} style={{ padding: '2px 0', overflowWrap: 'anywhere' }}>{l.name}, until {day(l.until!)}</div>)}</details>}
    </div>
  )
}
