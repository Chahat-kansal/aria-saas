'use client'
import { useEffect, useState } from 'react'
import { FEEDBACK_REASON_CODES, FEEDBACK_REASON_LABEL, MAX_FEEDBACK_REASON, type FeedbackReasonCode, type FeedbackRating } from '@/lib/aria/ask/feedback'
import { LiquidBurst } from '@/components/motion/LiquidHeart'

/**
 * PARITY-FEAT-1 P1 (parity row A8) — thumbs up / down on one Aria answer.
 *
 * Rendered only when the answer has a stored stamp (`messageTs`) AND a thread id: those are what the
 * rating is keyed on. An answer without them — one that was never stored, a gate's reply — shows no
 * thumbs rather than buttons that would save nothing.
 *
 * A down-vote opens an optional "what was wrong" (three reasons + other, and a note up to 500
 * characters). Skipping it still saves the down-vote: the reason helps, it is never a toll.
 * Every failure says so in place; nothing pretends to have saved.
 *
 * FEEDBACK-LEARN-1 P4 — on the LATEST answer (the parent passes `onRetry` only there), a 👎 is now
 * acted on: the next turn in this chat is told the owner marked it wrong (P1), so the note says
 * "Got it — I'll correct that", and "Try again with this in mind" re-runs it through the existing
 * regenerate path, which carries the 👎 fact. On an older answer the next turn is NOT told (its
 * "previous answer" is a later one), so the note stays the honest "this goes on Aria's fix list" and
 * there is no retry button.
 */
export interface SavedRating { rating: FeedbackRating; reason_code?: string | null; reason?: string | null }

/** GAPS-1 — on the last answer this opened below the fold, behind the composer. */
const intoView = (el: HTMLElement | null) => { el?.scrollIntoView?.({ block: 'nearest' }) }

export default function AnswerFeedback({
  conversationId, messageTs, initial, onSaved, onRetry, retryDisabled,
}: {
  conversationId: string
  messageTs: string
  initial?: SavedRating | null
  onSaved?: (r: SavedRating) => void
  /** FEEDBACK-LEARN-1 P4 — only on the latest answer: re-run it with the 👎 in mind (regenerate). */
  onRetry?: () => void
  retryDisabled?: boolean
}) {
  const [rating, setRating] = useState<FeedbackRating | null>(initial?.rating ?? null)
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState<FeedbackReasonCode | null>((initial?.reason_code as FeedbackReasonCode | null) ?? null)
  const [note, setNote] = useState(initial?.reason ?? '')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  // A reopened thread's ratings arrive after the answer has rendered; adopt them once, and never
  // over a choice the owner has just made in this sitting.
  useEffect(() => {
    if (!initial || rating !== null) return
    setRating(initial.rating)
    setCode((initial.reason_code as FeedbackReasonCode | null) ?? null)
    setNote(initial.reason ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial])

  const save = async (r: FeedbackRating, reasonCode: FeedbackReasonCode | null, reason: string | null) => {
    setSaving(true); setMsg(null)
    try {
      const res = await fetch('/api/aria/ask/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversation_id: conversationId, message_ts: messageTs, rating: r, reason_code: reasonCode, reason }),
      })
      const j = await res.json().catch(() => ({})) as { error?: string }
      if (!res.ok) throw new Error(j.error ?? 'Your rating was not saved.')
      setRating(r)
      onSaved?.({ rating: r, reason_code: reasonCode, reason })
      return true
    } catch (e) {
      setMsg((e as Error).message)
      return false
    } finally {
      setSaving(false)
    }
  }

  const up = async () => {
    setOpen(false)
    if (await save('up', null, null)) setMsg('Thanks — noted.')
  }
  // FEEDBACK-LEARN-1 P4 — what the owner is told is what will actually happen (see the header).
  const downNote = onRetry ? 'Got it — I’ll correct that.' : 'Thanks — this goes on Aria’s fix list.'
  const down = async () => {
    if (await save('down', code, note.trim() || null)) { setOpen(true); if (onRetry) setMsg(downNote) }
  }
  const sendReason = async () => {
    if (await save('down', code, note.trim() || null)) { setOpen(false); setMsg(downNote) }
  }
  /** One tap: whatever reason is in the box is saved first, so the retry is told it. */
  const retry = async () => {
    if (!onRetry) return
    if (open && !(await save('down', code, note.trim() || null))) return
    setOpen(false)
    onRetry()
  }

  return (
    <span className="ax-fb" role="group" aria-label="Rate this answer">
      <button type="button" className={'gh' + (rating === 'up' ? ' on' : '')} aria-pressed={rating === 'up'}
        aria-label="Good answer" disabled={saving} onClick={() => void up()} style={{ position: 'relative' }}>👍<LiquidBurst active={rating === 'up'} /></button>
      <button type="button" className={'gh' + (rating === 'down' ? ' on' : '')} aria-pressed={rating === 'down'}
        aria-label="Bad answer" disabled={saving} onClick={() => void down()}>👎</button>
      {msg && <span className="ax-fb-note" role="status">{msg}</span>}
      {onRetry && rating === 'down' && (
        <button type="button" className="go ax-fb-retry" disabled={saving || retryDisabled} onClick={() => void retry()}>
          Try again with this in mind
        </button>
      )}
      {open && (
        <span className="ax-fb-why" ref={intoView}>
          <span className="ax-fb-q">What was wrong? (optional)</span>
          <span className="ax-fb-codes">
            {FEEDBACK_REASON_CODES.map(c => (
              <button key={c} type="button" className={'gh' + (code === c ? ' on' : '')} aria-pressed={code === c}
                onClick={() => setCode(code === c ? null : c)}>{FEEDBACK_REASON_LABEL[c]}</button>
            ))}
          </span>
          <textarea value={note} maxLength={MAX_FEEDBACK_REASON} rows={2} placeholder="e.g. the waste figure was last week’s"
            onChange={e => setNote(e.target.value)} aria-label="What was wrong" />
          <span className="ax-fb-acts">
            <button type="button" className="gh" onClick={() => setOpen(false)} disabled={saving}>Skip</button>
            <button type="button" className="go" onClick={() => void sendReason()} disabled={saving}>{saving ? 'Saving…' : 'Send'}</button>
          </span>
        </span>
      )}
    </span>
  )
}
