'use client'
import { useEffect, useRef, useState } from 'react'
import { normaliseDeliverable, type TurnDeliverable } from '@/lib/aria/turn-outputs'

/**
 * PARITY-RESEARCH P3 — the research task's progress, inside the Ask thread.
 *
 * Polls GET /api/aria/research/<id> every 3 s while the task is queued or running and shows its REAL
 * steps (the engine writes each one as it does it). Cancel sends PATCH {action:'cancel'}. When the task
 * finishes with a document, the card fetches it through the SAME /api/aria/deliverables?id= read a
 * reopened thread uses and hands it up, so the finished report renders in the existing deliverable
 * card — no second document viewer.
 */
interface Step { label: string; state: 'pending' | 'active' | 'done' | 'failed' | 'skipped' }
interface TaskView { status: string; steps: Step[]; output_id: string | null; error_message: string | null }

const MARK: Record<Step['state'], string> = { pending: '○', active: '◐', done: '●', failed: '✕', skipped: '–' }

export function ResearchJobCard({ taskId, onDocument }: { taskId: string; onDocument: (d: TurnDeliverable) => void }) {
  const [view, setView] = useState<TaskView | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const handedUp = useRef(false)
  // The parent passes a fresh arrow each render; the poll must not restart for it.
  const onDocumentRef = useRef(onDocument)
  onDocumentRef.current = onDocument

  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const tick = async () => {
      try {
        const r = await fetch('/api/aria/research/' + encodeURIComponent(taskId))
        if (!r.ok) throw new Error(String(r.status))
        const j = await r.json() as TaskView
        if (stop) return
        setView(j); setReadError(null)
        if (j.output_id && !handedUp.current && (j.status === 'done' || j.status === 'cancelled')) {
          handedUp.current = true
          const d = await fetch('/api/aria/deliverables?id=' + encodeURIComponent(j.output_id)).then(x => (x.ok ? x.json() : null)).catch(() => null) as { deliverable?: unknown } | null
          const doc = normaliseDeliverable(d?.deliverable)
          if (doc && !stop) onDocumentRef.current(doc)
        }
        if (j.status === 'queued' || j.status === 'running') timer = setTimeout(tick, 3_000)
      } catch {
        if (stop) return
        setReadError('Could not read the research progress — retrying.')
        timer = setTimeout(tick, 6_000)
      }
    }
    void tick()
    return () => { stop = true; if (timer) clearTimeout(timer) }
  }, [taskId])

  const cancel = async () => {
    setCancelling(true)
    try {
      const r = await fetch('/api/aria/research/' + encodeURIComponent(taskId), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'cancel' }) })
      const j = await r.json().catch(() => ({})) as { status?: string }
      if (j.status && view) setView({ ...view, status: j.status })
    } finally { setCancelling(false) }
  }

  const status = view?.status ?? 'queued'
  const live = status === 'queued' || status === 'running'
  const headline = status === 'queued' ? 'Research queued'
    : status === 'running' ? 'Researching on the web'
    : status === 'done' ? 'Research finished'
    : status === 'cancelled' ? 'Research cancelled'
    : 'Research did not finish'

  return (
    <div className="ax-research" role="status" aria-live="polite">
      <div className="ax-research-h">
        <strong>{headline}</strong>
        {live && (
          <button type="button" className="ax-research-cancel" onClick={() => void cancel()} disabled={cancelling}>
            {cancelling ? 'Cancelling…' : 'Cancel'}
          </button>
        )}
      </div>
      {view && view.steps.length > 0 && (
        <ol className="ax-research-steps">
          {view.steps.map((s, i) => (
            <li key={i} className={'is-' + s.state}><span aria-hidden="true">{MARK[s.state] ?? '○'}</span> {s.label}</li>
          ))}
        </ol>
      )}
      {status === 'failed' && view?.error_message && <p className="ax-research-note">{view.error_message}</p>}
      {status === 'cancelled' && !view?.output_id && <p className="ax-research-note">Stopped before anything was found — nothing was saved.</p>}
      {(status === 'done' || (status === 'cancelled' && view?.output_id)) && <p className="ax-research-note">Saved to Made for you. Figures in the report come from the web sources it cites, not from your business data.</p>}
      {readError && <p className="ax-research-note">{readError}</p>}
    </div>
  )
}
