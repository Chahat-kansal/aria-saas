'use client'
import { useState } from 'react'
import { Btn, api, T } from './ui'

// INBOX-1 P2 — "Draft with Aria": a reply grounded in the live menu, stock, hours, bookings and the
// knowledge base. It lands in the composer for a person to edit and send — nothing goes out on its own.
export default function DraftButton({ threadId, setText }: { threadId: string; setText: (t: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  async function go() {
    setBusy(true); setNote(null)
    try {
      const r = await api<{ draft: { text: string; dietary: boolean } }>('/api/inbox/threads/' + threadId, { method: 'POST', json: { action: 'draft' } })
      setText(r.draft.text)
      if (r.draft.dietary) setNote('Allergen question — answered only from your recorded allergen fields.')
    } catch (e) { setNote((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      {note && <span style={{ fontSize: 12, color: T.warn }}>{note}</span>}
      <Btn disabled={busy} onClick={() => void go()}>{busy ? 'Drafting…' : '✨ Draft with Aria'}</Btn>
    </span>
  )
}
