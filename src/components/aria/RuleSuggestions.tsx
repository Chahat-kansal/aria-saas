'use client'
import { useEffect, useState } from 'react'

/**
 * FEEDBACK-LEARN-1 P2 — "You've marked 3 answers about takings wrong. Make this a house rule?"
 *
 * Suggestions Aria made from repeated 👎s (/api/aria/memory/proposals). NOTHING APPLIES UNTIL THE OWNER
 * CONFIRMS: "Make it a rule" (optionally reworded first) or "Not now". Shown on What Aria remembers and,
 * one at a time, above the Ask composer. Every control does something; every failure says so in place;
 * a list that could not be read says that, never "nothing to show". Mobile-first: full width, wrapping,
 * 44px tap targets.
 */
interface Proposal { id: string; topic_label: string; rule: string; evidence_count: number | null; question: string; cases?: Array<{ title: string; yes: boolean; at: string }> }

export default function RuleSuggestions({ max, refreshKey, compact, onDecided }: {
  max?: number
  /** Change it to refetch (e.g. after a 👎 is saved, or a new answer lands). */
  refreshKey?: string | number
  compact?: boolean
  onDecided?: () => void
}) {
  const [items, setItems] = useState<Proposal[] | null>([])
  const [editId, setEditId] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    fetch('/api/aria/memory/proposals')
      .then(async r => { if (!r.ok) throw new Error(); return r.json() as Promise<{ proposals?: Proposal[] }> })
      .then(j => { if (live) setItems(j.proposals ?? []) })
      .catch(() => { if (live) setItems(null) })
    return () => { live = false }
  }, [refreshKey])

  const decide = async (p: Proposal, action: 'confirm' | 'dismiss') => {
    setBusy(p.id); setNote(null)
    try {
      const res = await fetch('/api/aria/memory/proposals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: p.id, action, ...(action === 'confirm' && editId === p.id ? { content: text } : {}) }),
      })
      const j = await res.json().catch(() => ({})) as { error?: string }
      if (!res.ok) throw new Error(j.error ?? 'That was not saved. Try again.')
      setItems(prev => (prev ?? []).filter(x => x.id !== p.id))
      setEditId(null)
      setNote(action === 'confirm' ? 'Done — Aria follows this from your next question.' : 'Okay — Aria won’t suggest it again unless it keeps happening.')
      onDecided?.()
    } catch (e) {
      setNote((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (items === null) {
    // On the Ask surface an unreadable list stays quiet (it is not what the owner came for); on the
    // memory page it says so.
    return compact ? null : <div role="status" style={S.err}>Aria’s suggestions could not be read. Reload to try again.</div>
  }
  const shown = typeof max === 'number' ? items.slice(0, max) : items
  if (shown.length === 0 && !note) return null

  return (
    <section aria-label="Suggested house rules" style={compact ? S.wrapCompact : S.wrap}>
      {!compact && <h2 style={S.h}>Suggested house rules</h2>}
      {shown.map(p => (
        <div key={p.id} style={S.card}>
          <p style={S.q}>{p.cases ? p.question : p.evidence_count != null
            ? <>You’ve marked {p.evidence_count} answers about {p.topic_label} wrong. Make this a house rule?</>
            : <>You’ve marked several answers about {p.topic_label} wrong. Make this a house rule?</>}</p>
          {p.cases && p.cases.length > 0 && (
            <ul style={S.cases}>{p.cases.map(c => <li key={c.at}>{new Date(c.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}: you said {c.yes ? 'yes' : 'no'}{c.title ? ` to “${c.title}”` : ''}</li>)}</ul>
          )}
          {editId === p.id
            ? <textarea value={text} maxLength={500} rows={3} aria-label="House rule wording" onChange={e => setText(e.target.value)} style={S.ta} />
            : <p style={S.rule}>“{p.rule}”</p>}
          <div style={S.acts}>
            <button type="button" style={S.go} disabled={busy === p.id} onClick={() => void decide(p, 'confirm')}>
              {busy === p.id ? 'Saving…' : 'Make it a rule'}
            </button>
            {editId === p.id
              ? <button type="button" style={S.gh} disabled={busy === p.id} onClick={() => setEditId(null)}>Keep Aria’s wording</button>
              : <button type="button" style={S.gh} disabled={busy === p.id} onClick={() => { setEditId(p.id); setText(p.rule) }}>Change wording</button>}
            <button type="button" style={S.gh} disabled={busy === p.id} onClick={() => void decide(p, 'dismiss')}>Not now</button>
          </div>
        </div>
      ))}
      {note && <p role="status" style={S.note}>{note}</p>}
    </section>
  )
}

const btn: React.CSSProperties = { minHeight: 44, padding: '10px 16px', borderRadius: 12, fontSize: 14, cursor: 'pointer', flex: '1 1 auto' }
const S: Record<string, React.CSSProperties> = {
  wrap: { display: 'flex', flexDirection: 'column', gap: 10 },
  wrapCompact: { display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 8, width: '100%' },
  h: { fontSize: 16, fontWeight: 600, margin: 0 },
  card: { border: '1px solid rgba(127,184,151,.35)', background: 'rgba(127,184,151,.08)', borderRadius: 14, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 },
  q: { margin: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.4 },
  cases: { margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5, opacity: 0.85, overflowWrap: 'anywhere' },
  rule: { margin: 0, fontSize: 14, lineHeight: 1.45, overflowWrap: 'anywhere' },
  ta: { width: '100%', minWidth: 0, font: 'inherit', fontSize: 14, borderRadius: 10, padding: '8px 10px', border: '1px solid rgba(16,24,40,.15)', background: 'transparent', color: 'inherit', resize: 'vertical' },
  acts: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  go: { ...btn, background: '#2D5240', color: '#fff', border: '1px solid #2D5240' },
  gh: { ...btn, background: 'transparent', color: 'inherit', border: '1px solid rgba(127,184,151,.5)' },
  note: { margin: 0, fontSize: 13, opacity: 0.85 },
  err: { fontSize: 13, color: '#B42318' },
}
