'use client'
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { useEffect, useState } from 'react'

/**
 * FEAT-186 (A15, A18) — two things the owner can set on the chat that is open: whether Aria remembers it, and
 * their own tags. Tags are saved on Enter, on Done, and when the field loses focus; a refused save keeps what was
 * typed and says why. A chat that does not exist yet can have memory switched off; tags wait for the first answer.
 */
export default function ChatMarksControls({ conversationId, memoryOff, onMemoryOff, disabled }: {
  conversationId: string | null; memoryOff: boolean; onMemoryOff: (off: boolean) => void; disabled?: boolean
}) {
  const read = useReader()
  const [saved, setSaved] = useState<string[] | null>(null)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    setSaved(null); setEditing(false); setNote(null)
    if (!conversationId) return
    let gone = false
    read<{ tags: string[]; memory_off: boolean }>('/api/aria/ask/thread?id=' + encodeURIComponent(conversationId), { what: 'this chat’s tags', quiet: true, fresh: true })
      .then(j => { if (!gone) { setSaved(j.tags); setDraft(j.tags.join(', ')); onMemoryOff(j.memory_off) } })
      .catch(e => { if (!gone) setNote((e as Error).message) })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per chat; onMemoryOff is a state setter
  }, [conversationId, read])

  async function patch(body: { tags?: string[]; memory_off?: boolean }): Promise<{ tags: string[]; memory_off: boolean } | null> {
    setBusy(true); setNote(null)
    try {
      const r = await saveFetch('/api/aria/ask/thread', { inline: true, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: conversationId, ...body }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'That was not saved. Please try again.')
      return j.thread
    } catch (e) { setNote((e as Error).message); return null } finally { setBusy(false) }
  }

  async function toggleMemory() {
    const next = !memoryOff
    if (!conversationId) { onMemoryOff(next); return }
    const t = await patch({ memory_off: next })
    if (t) onMemoryOff(t.memory_off)
  }

  async function saveTags() {
    if (busy || saved === null) return
    if (draft.trim() === saved.join(', ')) { setEditing(false); return }
    const t = await patch({ tags: draft.split(',') })
    if (t) { setSaved(t.tags); setDraft(t.tags.join(', ')); setEditing(false) }
  }

  return (
    <>
      <button type="button" className={'mode' + (memoryOff ? ' on' : '')} aria-pressed={memoryOff} disabled={disabled || busy} onClick={() => void toggleMemory()}
        title={memoryOff ? 'Aria does not use or keep memories in this chat. Tap to turn memory back on' : 'Turn memory off for this chat: Aria uses none of what she remembers and keeps nothing from it'}>
        {memoryOff ? '🧠 Memory off in this chat' : '🧠 Memory on'}
      </button>
      {conversationId && saved !== null && !editing && (
        <button type="button" className="mode" disabled={busy} onClick={() => setEditing(true)}>🏷 {saved.length ? saved.map(t => '#' + t).join(' ') : 'Add tags'}</button>
      )}
      {editing && (
        <span className="ax-tagedit">
          <label htmlFor="ax-tags">Tags, with commas between</label>
          <input id="ax-tags" value={draft} autoFocus maxLength={140} placeholder="catering, christmas" enterKeyHint="done"
            onChange={e => setDraft(e.target.value)} onBlur={() => void saveTags()}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void saveTags() } if (e.key === 'Escape') { e.stopPropagation(); setDraft((saved ?? []).join(', ')); setEditing(false) } }} />
        </span>
      )}
      {note && <span className="ax-goal-err" role="alert">{note}</span>}
    </>
  )
}
