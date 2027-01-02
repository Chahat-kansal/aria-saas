'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useReader } from '@/lib/query/use-read'
import { markdownToPlainLines } from '@/lib/aria/markdown-lite'
import type { Merged } from '@/lib/aria/works/merged-report'

/** GAPS-1 (G3) — start several jobs for a goal at once and watch each one's real step. */
interface Job { id: string; title: string; status: string; steps: Array<{ label: string; state: string }> | null; output_id: string | null; error_message: string | null; /** M11P4 — started together. */ batch?: string | null }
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
  const read = useReader()
  const running = !!jobs?.some(live)
  const [report, setReport] = useState<(Merged & { batch: string }) | null>(null)
  const batches = [...new Set((jobs ?? []).flatMap(j => (j.batch ? [j.batch] : [])))].map(b => ({ b, jobs: jobs!.filter(j => j.batch === b) })).filter(x => x.jobs.length > 1 && !x.jobs.some(live))
  const open = async (b: string) => {
    if (report?.batch === b) { setReport(null); return }
    setNote(null)
    try { setReport({ ...(await read<{ report: Merged }>(url + '?report=' + encodeURIComponent(b), { fresh: true })).report, batch: b }) } catch (e) { setNote((e as Error).message || 'The report could not be opened. Try again.') }
  }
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
      {batches.map(({ b, jobs: js }) => (
        <div key={b} style={{ marginTop: 10 }}>
          <button style={{ ...btn, background: 'transparent', color: 'inherit' }} aria-expanded={report?.batch === b} onClick={() => void open(b)}>{report?.batch === b ? 'Close the report' : `Read these ${js.length} as one report`}</button>
          {report?.batch === b && <section aria-label={report.title} style={{ marginTop: 10, fontSize: 15, lineHeight: 1.55 }}>
            <p style={{ margin: 0, fontWeight: 600 }}>{report.finished} of {report.of} jobs are in it.</p>
            <ul style={{ margin: '6px 0 0', paddingLeft: 20, listStyle: 'disc' }}>{report.checks.map((c, i) => <li key={i} style={{ overflowWrap: 'anywhere', fontWeight: c.ok ? 400 : 600 }}>{c.says}</li>)}</ul>
            {report.parts.filter(p => p.text).map(p => <div key={p.title} style={{ marginTop: 16 }}>
              <h4 style={{ margin: 0, fontSize: 16, fontWeight: 600, overflowWrap: 'anywhere' }}>{p.title}</h4>
              <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{markdownToPlainLines(p.text!)}</p>
            </div>)}
          </section>}
        </div>
      ))}
    </div>
  )
}
