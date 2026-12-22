'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { loadJson } from '@/lib/ui/load-json'
import { FEEDBACK_REASON_LABEL, type FeedbackReasonCode } from '@/lib/aria/ask/feedback'
import { THREAD_PARAM } from '@/lib/aria/thread-session'

/**
 * PARITY-FEAT-1 P1 — THE EVAL / LEARNING BACKLOG: every Aria answer an owner marked 👎, newest
 * first, with the question, what the answer said, and why it was wrong. This is the list the
 * founder reads to decide what Aria's next quality sprint fixes. Private (incognito) chats never
 * appear here — the route excludes them.
 *
 * Honest states only: a failed read says it failed (with Retry); "no down-votes" means none were read.
 */
interface Item {
  id: string; conversation_id: string; thread_title: string | null
  reason_code: string | null; reason: string | null; rated_at: string
  question: string | null; answer: string | null
}
interface Backlog { items: Item[]; down_count: number; up_count: number | null }

const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 12, padding: '18px 20px' }

export function AnswerFeedbackBacklog() {
  const [data, setData] = useState<Backlog | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true); setErr(null)
    loadJson<Backlog>('/api/aria/ask/feedback?backlog=1', { timeoutMs: 30000, what: 'Answer feedback' })
      .then(d => { if (!cancelled) setData(d) })
      .catch(e => { if (!cancelled) { setErr(e instanceof Error ? e.message : 'Answer feedback could not be read.'); setData(null) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [attempt])

  return (
    <section style={{ ...card, marginTop: 18 }} aria-labelledby="fb-backlog-h">
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <h2 id="fb-backlog-h" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>Answers you marked 👎</h2>
        {data && (
          <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
            {data.down_count} down{data.up_count == null ? ' · 👍 count unknown' : ' · ' + data.up_count + ' 👍'}
          </span>
        )}
      </div>
      <p style={{ fontSize: 12, color: 'var(--text-tertiary)', margin: '4px 0 12px' }}>
        Aria&apos;s fix list. Each one is checked when Aria&apos;s answers are next improved. Private chats are never included.
      </p>
      {loading ? (
        <p style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>Loading…</p>
      ) : err ? (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)', flex: 1, minWidth: 180 }}>{err}</span>
          <button onClick={() => setAttempt(a => a + 1)} style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid var(--divider)', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Retry</button>
        </div>
      ) : !data || data.items.length === 0 ? (
        <p style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>No answers marked 👎 yet. Use 👍 / 👎 under any answer in Ask Aria.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {data.items.map(it => (
            <li key={it.id} style={{ borderTop: '1px solid var(--divider)', padding: '10px 0', minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline', fontSize: 12 }}>
                <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                  {it.reason_code ? (FEEDBACK_REASON_LABEL[it.reason_code as FeedbackReasonCode] ?? it.reason_code) : 'No reason given'}
                </span>
                <span style={{ color: 'var(--text-tertiary)' }}>{new Date(it.rated_at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                <Link href={'/dashboard/ask-aria?' + THREAD_PARAM + '=' + encodeURIComponent(it.conversation_id)} style={{ color: 'var(--text-violet)', textDecoration: 'none', marginLeft: 'auto' }}>
                  Open chat →
                </Link>
              </div>
              {it.question && <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: '6px 0 2px', overflowWrap: 'anywhere' }}><b>You asked:</b> {it.question}</p>}
              {it.answer && <p style={{ fontSize: 12.5, color: 'var(--text-tertiary)', margin: '2px 0', overflowWrap: 'anywhere' }}><b>Aria said:</b> {it.answer}</p>}
              {it.reason && <p style={{ fontSize: 12.5, color: 'var(--text-primary)', margin: '4px 0 0', overflowWrap: 'anywhere' }}>&ldquo;{it.reason}&rdquo;</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
