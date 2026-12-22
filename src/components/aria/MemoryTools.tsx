'use client'
import { useState } from 'react'
import { saveTextFile } from '@/lib/aria/thread-export'

/**
 * GAPS-1 (H3, H8) — bring memory in, take it out, or clear it. Three quiet actions, each opened only when
 * asked for. An import shows its list and saves only what stays ticked; clearing needs the word typed.
 */
interface Item { content: string; sensitive: boolean; already: boolean }
interface Exportable { content: string; kind: string; topic: string | null; created_at: string }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, border: '1px solid var(--divider, rgba(232,237,231,0.16))', background: 'transparent', color: 'var(--text-primary, #E8EDE7)', cursor: 'pointer' }
const go: React.CSSProperties = { ...btn, background: '#2D5240', color: '#fff', border: '1px solid #2D5240' }
const field: React.CSSProperties = { width: '100%', fontSize: 16, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--divider, rgba(232,237,231,0.16))', background: 'transparent', color: 'inherit', boxSizing: 'border-box' }

export default function MemoryTools({ memories, onChanged }: { memories: Exportable[]; onChanged: () => void }) {
  const [open, setOpen] = useState<'import' | 'reset' | null>(null)
  const [text, setText] = useState('')
  const [items, setItems] = useState<Item[] | null>(null)
  const [keep, setKeep] = useState<Set<number>>(new Set())
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const post = async (url: string, body: unknown) => {
    setBusy(true); setNote(null)
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({})) as Record<string, unknown>
      if (!r.ok) { setNote(String(j.error ?? 'That didn’t work. Try again.')); return null }
      return j
    } catch { setNote('No connection. Nothing has changed.'); return null } finally { setBusy(false) }
  }
  const toggle = (w: 'import' | 'reset') => { setNote(null); setItems(null); setOpen(o => (o === w ? null : w)) }

  const read = async () => {
    const j = await post('/api/aria/memory/import', { text })
    if (!j) return
    const list = (j.items ?? []) as Item[]
    setItems(list); setKeep(new Set(list.flatMap((x, i) => (x.already || x.sensitive ? [] : [i]))))
    if (Number(j.skipped_private) > 0) setNote(j.skipped_private + ' left out: they hold account, card or ID numbers.')
  }
  const save = async () => {
    const j = await post('/api/aria/memory/import', { keep: (items ?? []).filter((_, i) => keep.has(i)).map(x => x.content) })
    if (!j) return
    setNote('Saved ' + j.saved + (Number(j.already) > 0 ? '. Aria already knew ' + j.already : '') + '.'); setItems(null); setText(''); setOpen(null); onChanged()
  }
  const reset = async () => {
    const j = await post('/api/aria/memory/reset', { confirm: word })
    if (!j) return
    setNote(j.warning ? String(j.warning) : 'Done. Aria has forgotten ' + j.forgotten + ' thing' + (j.forgotten === 1 ? '' : 's') + '.'); setWord(''); setOpen(null); onChanged()
  }
  const download = () => {
    saveTextFile('aria-memory-' + new Date().toISOString().slice(0, 10) + '.json', 'application/json', JSON.stringify({ memories: memories.map(m => ({ content: m.content, kind: m.kind, topic: m.topic, saved: m.created_at })) }, null, 2))
    setNote('Saved ' + memories.length + ' to a file. You can bring it back with Import.')
  }

  return (
    <section aria-label="Move or clear memory" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button style={btn} aria-expanded={open === 'import'} onClick={() => toggle('import')}>Import</button>
        <button style={btn} disabled={memories.length === 0} onClick={download}>Export</button>
        <button style={btn} aria-expanded={open === 'reset'} onClick={() => toggle('reset')}>Forget everything</button>
      </div>
      {open === 'import' && !items && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="mem-import" style={{ fontSize: 14 }}>Paste what another assistant remembers about your business, one fact per line, or the text of an Aria export.</label>
          <textarea id="mem-import" style={field} rows={6} value={text} onChange={e => setText(e.target.value)} />
          <div><button style={go} disabled={busy || !text.trim()} onClick={() => void read()}>{busy ? 'Reading…' : 'Show me the list'}</button></div>
        </div>
      )}
      {open === 'import' && items && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <p style={{ margin: 0, fontSize: 14 }}>Keep the ones that are right. Nothing is saved yet.</p>
          {items.map((x, i) => (
            <label key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', minHeight: 44, padding: '10px 0', fontSize: 14, lineHeight: 1.45, opacity: x.already ? 0.6 : 1 }}>
              <input type="checkbox" checked={keep.has(i)} disabled={x.already} style={{ width: 20, height: 20, flexShrink: 0 }}
                onChange={() => setKeep(s => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })} />
              <span style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{x.content}{x.already ? ' (already saved)' : x.sensitive ? ' (personal: only used if sensitive topics are on)' : ''}</span>
            </label>
          ))}
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={go} disabled={busy || keep.size === 0} onClick={() => void save()}>{busy ? 'Saving…' : 'Keep ' + keep.size}</button>
            <button style={btn} onClick={() => setItems(null)}>Back</button>
          </div>
        </div>
      )}
      {open === 'reset' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="mem-reset" style={{ fontSize: 14, lineHeight: 1.5 }}>Aria forgets everything on this page and the short summaries of past chats. Your chats and house rules stay. This can’t be undone here, so export first if you may want it back. Type FORGET to go ahead.</label>
          <input id="mem-reset" style={{ ...field, maxWidth: 220 }} value={word} onChange={e => setWord(e.target.value)} autoComplete="off" />
          <div><button style={{ ...go, background: '#B42318', borderColor: '#B42318' }} disabled={busy || word.trim().toUpperCase() !== 'FORGET'} onClick={() => void reset()}>{busy ? 'Forgetting…' : 'Forget everything'}</button></div>
        </div>
      )}
      {note && <p role="status" style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary, #A8B5A8)' }}>{note}</p>}
    </section>
  )
}
