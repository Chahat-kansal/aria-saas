'use client'
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import type { RuleDraft } from '@/lib/aria/rule-drafts'

/** S3-2 — house rules drafted from the till, each waiting for a yes. Nothing is drawn when there are none. */
export default function RuleDrafts({ onSaved }: { onSaved?: () => void }) {
  const { data, reload } = useRead<{ drafts: RuleDraft[] }>('/api/aria/rule-drafts', { quiet: true, what: 'rules drafted from your till' }), [words, setWords] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [note, setNote] = useState<string | null>(null)
  if (!data?.drafts.length) return note ? <p role="status" style={{ fontSize: 15 }}>{note}</p> : null
  const line = '1px solid var(--divider, rgba(232,237,231,.16))', btn: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 12, fontSize: 15, fontWeight: 600, border: line, background: 'transparent', color: 'inherit', cursor: 'pointer' }
  const answer = async (d: RuleDraft, yes: boolean) => {
    setBusy(true); setNote(null)
    const r = await saveFetch('/api/aria/rule-drafts', { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: d.key, yes, words: words[d.key] ?? null }) }).catch(() => null), j = await r?.json().catch(() => null) as { error?: string } | null
    setNote(r?.ok ? yes ? 'Saved as a house rule. Aria follows it from now on.' : 'Okay. It is not a rule, and you will not be asked again.' : j?.error ?? 'No connection. Nothing was saved.')
    await reload(); if (r?.ok && yes) onSaved?.(); setBusy(false)
  }
  return (
    <section aria-label="Rules drafted from your till" style={{ border: line, borderRadius: 14, padding: 16 }}>
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Are these your rules?</h2>
      <p style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary, #A8B5A8)' }}>Counted from your till. Change the words if they are not quite right. Nothing is a rule until you say yes.</p>
      {data.drafts.map(d => (
        <div key={d.key} style={{ marginTop: 16, paddingTop: 16, borderTop: line }}>
          <textarea aria-label="The rule, in your words" value={words[d.key] ?? d.content} onChange={e => setWords(w => ({ ...w, [d.key]: e.target.value }))} rows={2} maxLength={500} style={{ width: '100%', boxSizing: 'border-box', fontSize: 16, lineHeight: 1.4, padding: '10px 12px', borderRadius: 10, border: line, background: 'transparent', color: 'inherit', resize: 'vertical' }} />
          <p style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary, #A8B5A8)' }}>{d.saw}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            <button style={{ ...btn, background: '#2D5240', borderColor: '#2D5240', color: '#fff' }} disabled={busy || (words[d.key] !== undefined && words[d.key].trim().length < 5)} onClick={() => void answer(d, true)}>Yes, that’s a rule</button>
            <button style={btn} disabled={busy} onClick={() => void answer(d, false)}>No</button>
          </div>
        </div>
      ))}
      {note && <p role="status" style={{ margin: '12px 0 0', fontSize: 15, lineHeight: 1.5 }}>{note}</p>}
    </section>
  )
}
