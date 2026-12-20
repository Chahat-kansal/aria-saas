'use client'
import { useState } from 'react'

/**
 * PARITY-9 P4 — comments for an invited COMMENTER on the shared page. Rendered only when the server has
 * already decided this invite may comment (viewers and public links never get this component).
 */
type Comment = { id: string; author: string; body: string; created_at: string; mine: boolean; from_owner: boolean }

export function CommentBox({ token, initial }: { token: string; initial: Comment[] }) {
  const [comments, setComments] = useState<Comment[]>(initial)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function send() {
    const body = text.trim()
    if (!body) return
    setBusy(true); setErr('')
    try {
      const res = await fetch('/api/public/share/' + encodeURIComponent(token) + '/comments', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body }), referrerPolicy: 'no-referrer',
      })
      const j = await res.json().catch(() => ({})) as { comments?: Comment[]; error?: string }
      if (!res.ok) { setErr(res.status === 404 ? 'This link has been turned off.' : (j.error ?? 'Your comment was not saved.')); return }
      setComments(j.comments ?? comments); setText('')
    } catch { setErr('Your comment was not saved — check your connection and try again.') } finally { setBusy(false) }
  }

  return (
    <section aria-label="Comments" style={{ marginTop: 24 }}>
      <h2 style={{ fontSize: 16, margin: '0 0 10px', color: '#101828' }}>Comments</h2>
      {comments.length === 0 && <p style={{ fontSize: 14, color: '#475467', margin: '0 0 10px' }}>No comments yet.</p>}
      <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {comments.map(c => (
          <li key={c.id} style={{ background: '#fff', border: '1px solid rgba(16,24,40,0.10)', borderRadius: 12, padding: '8px 12px' }}>
            <div style={{ fontSize: 12, color: '#475467' }}>{c.mine ? 'You' : c.author} · {new Date(c.created_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Melbourne' })}</div>
            <div style={{ fontSize: 15, lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#101828' }}>{c.body}</div>
          </li>
        ))}
      </ul>
      <label htmlFor="share-comment" style={{ fontSize: 13, color: '#475467' }}>Add a comment</label>
      <textarea id="share-comment" value={text} onChange={e => setText(e.target.value)} maxLength={4000} rows={3}
        style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4, padding: 10, borderRadius: 10, border: '1px solid rgba(16,24,40,0.15)', fontSize: 15, fontFamily: 'inherit' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
        <button type="button" disabled={busy || !text.trim()} onClick={() => void send()}
          style={{ minHeight: 44, padding: '0 18px', borderRadius: 10, border: 'none', background: '#2D5240', color: '#fff', fontSize: 15, cursor: 'pointer', opacity: busy || !text.trim() ? 0.5 : 1 }}>{busy ? 'Saving…' : 'Comment'}</button>
        {err && <span role="alert" style={{ fontSize: 13, color: '#B42318' }}>{err}</span>}
      </div>
    </section>
  )
}
