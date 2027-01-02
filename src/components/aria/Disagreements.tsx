'use client'
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useReader } from '@/lib/query/use-read'
import type { Disagreement } from '@/lib/aria/disagree'

/** S8c — two parts of Aria say different things. Both are shown with where they came from; the owner settles it. Nothing is drawn when they agree. */
export default function Disagreements({ onSettled }: { onSettled?: () => void }) {
  const [items, setItems] = useState<Disagreement[]>([]), [note, setNote] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const read = useReader()
  const load = useCallback(async () => {
    const j = await read<{ items?: Disagreement[]; not_read?: string[] }>('/api/aria/disagree', { fresh: true }).catch(() => null)
    if (!j) { setNote('Whether any of these disagree could not be checked just now.'); return }
    setItems(j.items ?? []); setNote(j.not_read?.length ? `Not everything could be compared: ${j.not_read.join(', ')} could not be read.` : null)
  }, [read])
  useEffect(() => { void load() }, [load])
  const pick = async (d: Disagreement, keep: string) => {
    setBusy(true)
    const r = await saveFetch('/api/aria/disagree', { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: d.key, keep }) }).catch(() => null), j = await r?.json().catch(() => null) as { items?: Disagreement[]; error?: string } | null
    if (r?.ok && j) { setItems(j.items ?? []); setNote(d.measure === 'takings' ? 'Settled.' : d.measure === 'order' ? 'Settled. That item has come off the other order. What is left of each order still waits for your yes.' : 'Settled. The other one is put away. Yours is still waiting for your yes.'); onSettled?.() }
    else { setNote(j?.error ?? 'No connection. Nothing was settled.'); if (r?.status === 409) await load() }
    setBusy(false)
  }
  if (!items.length && !note) return null
  const soft = 'var(--text-secondary, #A8B5A8)', line = '1px solid var(--divider, rgba(232,237,231,.16))'
  return (
    <section aria-label="Aria does not agree with herself" style={{ marginBottom: 24 }}>
      {items.length > 0 && <>
        <h2 style={{ margin: '0 0 4px', fontSize: 18, fontWeight: 600 }}>{items.length === 1 ? 'One thing Aria gives two answers to' : `${items.length} things Aria gives two answers to`}</h2>
        <p style={{ margin: '0 0 8px', fontSize: 14, lineHeight: 1.5, color: soft }}>Pick the one you go with. Picking is not approving.</p>
      </>}
      {items.map(d => (
        <div key={d.key} style={{ padding: '14px 0', borderTop: line }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 600, overflowWrap: 'anywhere' }}>{d.about}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 12 }}>
            {d.claims.map(c => (
              <div key={c.ref} style={{ border: line, borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <b style={{ fontSize: 16, overflowWrap: 'anywhere' }}>{c.says}</b>
                <span style={{ fontSize: 13, color: soft }}>{c.source}, {new Date(c.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'numeric' })}</span>
                {c.why && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: soft, overflowWrap: 'anywhere' }}>{c.why.length > 260 ? c.why.slice(0, 259).replace(/\s+\S*$/, '') + '…' : c.why}</p>}
                <button disabled={busy} onClick={() => void pick(d, c.ref)} style={{ marginTop: 'auto', minHeight: 44, borderRadius: 12, border: line, background: 'transparent', color: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Go with this</button>
              </div>
            ))}
          </div>
        </div>
      ))}
      {note && <p role="status" style={{ margin: '8px 0 0', fontSize: 14, color: soft }}>{note}</p>}
    </section>
  )
}
