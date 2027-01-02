'use client'
import { useCallback, useEffect, useState } from 'react'

/**
 * PARITY-12 P5 — THE LIVE JOB STRIP, above the Ask composer.
 *
 * Shows work Aria is doing in the background RIGHT NOW (aria_user_tasks queued / running / needs_input, via
 * the existing GET /api/owner/jobs), with its REAL current step — no fake progress. Each job can be:
 *   Stop   → PATCH {action:'cancel'}  (the runner now respects it: a cancelled job never turns into "done")
 *   Change → PATCH {action:'steer', note} — a queued job takes the change before it starts; a running job
 *            is stopped and restarted with the change (the strip says so).
 * Polls every 5 s only while something is running; renders nothing when nothing is. 44px targets, 375px-safe.
 */
interface Job { id: string; title: string; status: string; steps: Array<{ label: string; state: string }>; progress_step: number; started_at: string | null }

export function JobStrip({ businessId, refreshKey }: { businessId: string | null | undefined; refreshKey?: unknown }) {
  const [jobs, setJobs] = useState<Job[]>([])
  const [steering, setSteering] = useState<string | null>(null)
  const [stepsOf, setStepsOf] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!businessId) return
    const r = await fetch('/api/owner/jobs?business_id=' + encodeURIComponent(businessId)).catch(() => null)
    if (!r || !r.ok) return
    const j = await r.json().catch(() => null) as { running?: Job[] } | null
    setJobs(j?.running ?? [])
  }, [businessId])

  useEffect(() => { load() }, [load, refreshKey])
  useEffect(() => {
    if (jobs.length === 0) return
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [jobs.length, load])

  async function patch(id: string, body: Record<string, unknown>) {
    const r = await fetch('/api/owner/jobs/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, ...body }) })
    const j = await r.json().catch(() => ({})) as { error?: string; restarted?: boolean }
    setMsg(r.ok ? (body.action === 'cancel' ? 'Stopped.' : j.restarted ? 'Restarted with your change.' : 'Change added — it will use it when it starts.') : (j.error ?? 'That did not work.'))
    setSteering(null); setNote('')
    load()
  }

  if (!businessId || (jobs.length === 0 && !msg)) return null
  return (
    <div className="ax-jobstrip" role="region" aria-label="Aria is working on" style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '0 0 8px', maxHeight: '32vh', overflowY: 'auto', flexShrink: 0 }}>
      {jobs.map(j => {
        const step = j.steps[Math.min(j.progress_step, Math.max(0, j.steps.length - 1))]
        return (
          <div key={j.id} style={{ border: '1px solid rgba(127,184,151,.45)', borderRadius: 12, padding: '8px 10px', background: 'rgba(45,82,64,.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, background: '#2D5240', animation: j.status === 'running' ? 'ax-job-pulse 1.4s ease-in-out infinite' : undefined }} />
              <span style={{ flex: '1 1 calc(100% - 20px)', minWidth: 0, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <b>{j.title}</b>{step ? ' — ' + step.label : ''}{j.status === 'queued' ? ' (starting)' : j.status === 'needs_input' ? ' (needs you)' : ''}
              </span>
              {j.steps.length > 1 && <button aria-expanded={stepsOf === j.id} aria-label={'Steps of ' + j.title} onClick={() => setStepsOf(stepsOf === j.id ? null : j.id)} style={{ minHeight: 44, minWidth: 44, padding: '0 10px', borderRadius: 10, border: '1px solid var(--ax-c-line,rgba(0,0,0,.15))', background: 'var(--ax-c-panel,#fff)', color: 'inherit' }}>Steps</button>}
              <button onClick={() => { setSteering(steering === j.id ? null : j.id); setMsg(null) }} style={{ minHeight: 44, minWidth: 44, padding: '0 10px', borderRadius: 10, border: '1px solid var(--ax-c-line,rgba(0,0,0,.15))', background: 'var(--ax-c-panel,#fff)' }}>Change</button>
              <button onClick={() => patch(j.id, { action: 'cancel' })} style={{ minHeight: 44, minWidth: 44, padding: '0 10px', borderRadius: 10, border: '1px solid var(--ax-c-line,rgba(0,0,0,.15))', background: 'var(--ax-c-panel,#fff)' }}>Stop</button>
            </div>
            {stepsOf === j.id && (
              <ol style={{ listStyle: 'none', margin: '8px 0 2px', padding: 0, fontSize: 14, lineHeight: 1.6 }}>
                {j.steps.map((s, i) => <li key={i} style={{ opacity: s.state === 'pending' ? 0.6 : 1 }}><span aria-hidden>{s.state === 'done' ? '✓ ' : s.state === 'failed' ? '✕ ' : s.state === 'active' ? '● ' : '○ '}</span>{s.label}<span className="sr-only">{s.state === 'done' ? ', done' : s.state === 'active' ? ', doing this now' : s.state === 'failed' ? ', did not finish' : ', still to do'}</span></li>)}
              </ol>
            )}
            {steering === j.id && (
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. only include Bidfood" aria-label={'Change ' + j.title}
                  style={{ flex: 1, minWidth: 0, minHeight: 44, fontSize: 16, borderRadius: 10, border: '1px solid var(--ax-c-line,rgba(0,0,0,.15))', padding: '0 10px' }} />
                <button disabled={note.trim().length < 3} onClick={() => patch(j.id, { action: 'steer', note })} style={{ minHeight: 44, padding: '0 12px', borderRadius: 10, border: 'none', background: '#2D5240', color: '#fff' }}>Send</button>
              </div>
            )}
          </div>
        )
      })}
      {jobs.length > 1 && <a href="/dashboard/agents/now" style={{ fontSize: 14, color: 'inherit', minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>Stop everything</a>}
      {msg && <div role="status" style={{ fontSize: 12, opacity: .8 }}>{msg}</div>}
      <style>{'@keyframes ax-job-pulse { 0%,100% { opacity:1 } 50% { opacity:.3 } }'}</style>
    </div>
  )
}
