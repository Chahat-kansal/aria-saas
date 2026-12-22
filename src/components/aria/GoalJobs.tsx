'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'

/** GAPS-1 (G3) — start several jobs for a goal at once and watch each one's real step. */
interface Job { id: string; title: string; status: string; steps: Array<{ label: string; state: string }> | null; output_id: string | null; error_message: string | null }
const live = (j: Job) => j.status === 'queued' || j.status === 'running'
const said = (j: Job) => {
  if (live(j)) return (j.steps?.find(s => s.state === 'active')?.label ?? 'Starting') + '…'
  return j.status === 'done' ? 'Done' : j.status === 'cancelled' ? 'Stopped' : j.error_message ?? 'Didn’t finish'
}
const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, border: '1px solid rgba(127,184,151,0.3)', background: '#2D5240', color: '#fff', cursor: 'pointer' }

export default function GoalJobs({ goalId }: { goalId: string }) {
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [text, setText] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const url = '/api/aria/goals/' + encodeURIComponent(goalId) + '/jobs'
  const load = useCallback(async () => {
    const r = await fetch(url).catch(() => null)
    const j = await r?.json().catch(() => null) as { jobs?: Job[]; error?: string } | null
    if (r?.ok) setJobs(j?.jobs ?? []); else setNote(j?.error ?? 'This goal’s jobs could not be read.')
  }, [url])
  useEffect(() => { void load() }, [load])
  const running = !!jobs?.some(live)
  useEffect(() => { if (!running) return; const t = setInterval(() => void load(), 5000); return () => clearInterval(t) }, [running, load])
  const start = async () => {
    setBusy(true); setNote(null)
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobs: text }) })
      const j = await r.json().catch(() => ({})) as { error?: string }
      if (!r.ok) setNote(j.error ?? 'The jobs could not be started.'); else { setText(''); await load() }
    } catch { setNote('No connection. Nothing was started.') } finally { setBusy(false) }
  }
  return (
    <div>
      <div className="text-xs font-medium mb-1">Jobs for this goal</div>
      <label htmlFor={'gj-' + goalId} className="text-xs" style={{ display: 'block', color: 'var(--text-secondary)', marginBottom: 6 }}>Write up to four, one per line. They run at the same time and use this goal’s instructions and files. Nothing is sent or changed.</label>
      <textarea id={'gj-' + goalId} rows={3} value={text} onChange={e => setText(e.target.value)} placeholder={'Compare what our three milk suppliers charge\nFind our quietest two hours each weekday'}
        style={{ width: '100%', boxSizing: 'border-box', fontSize: 16, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--divider, rgba(232,237,231,0.16))', background: 'transparent', color: 'inherit' }} />
      <button style={{ ...btn, marginTop: 6, opacity: busy || !text.trim() ? 0.5 : 1 }} disabled={busy || !text.trim()} onClick={() => void start()}>{busy ? 'Starting…' : 'Start'}</button>
      {note && <p role="status" className="text-xs" style={{ marginTop: 6 }}>{note}</p>}
      <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>{(jobs ?? []).map(j => (
        <li key={j.id} style={{ padding: '10px 0', borderTop: '1px solid var(--divider, rgba(232,237,231,0.1))', fontSize: 14, lineHeight: 1.45 }}>
          <span style={{ overflowWrap: 'anywhere' }}>{j.title}</span>
          <div aria-live="polite" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{said(j)}{j.output_id && <> · <Link href={'/dashboard/ask-aria?made=1'} style={{ color: '#7FB897' }}>Open in Made for you</Link></>}</div>
        </li>
      ))}</ul>
    </div>
  )
}
