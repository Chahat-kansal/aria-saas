'use client'
import { saveFetch } from '@/lib/api/save-fetch'
import { useEffect, useState, useRef } from 'react'
import MemoryTools from '@/components/aria/MemoryTools'
import MemoryPrivacySwitches from '@/components/aria/MemoryPrivacySwitches'
import RuleDrafts from '@/components/aria/RuleDrafts'
import RuleSuggestions from '@/components/aria/RuleSuggestions'
import RuleOriginLine from '@/components/aria/RuleOriginLine'
import type { RuleOrigin } from '@/lib/aria/rule-origin'
import Link from 'next/link'

interface Memory {
  id: string
  kind: string
  content: string
  topic: string | null
  importance: number
  confidence: number
  source_type: string
  created_at: string
  last_referenced_at: string | null
  reference_count: number
  // PARITY-FEAT-1 P4 — additive fields from /api/aria/memory
  sensitivity?: 'normal' | 'sensitive'
  owner_edited_at?: string | null
  source_conversation_id?: string | null
  embedding_model?: string | null
}

const KIND_COLOURS: Record<string, { bg: string; text: string }> = {
  preference: { bg: 'rgba(127,119,221,0.12)', text: '#3C3489' },
  fact:       { bg: 'rgba(127,184,151,0.12)', text: '#2D5240' },
  tried:      { bg: 'rgba(239,159,39,0.12)',  text: '#854F0B' },
  decision:   { bg: 'rgba(55,138,221,0.12)',  text: '#0C447C' },
  concern:    { bg: 'rgba(226,75,74,0.12)',   text: '#791F1F' },
  goal:       { bg: 'rgba(99,153,34,0.12)',   text: '#385713' },
}

const KINDS = ['preference', 'fact', 'tried', 'decision', 'concern', 'goal'] as const

const VALID_KINDS = ['preference', 'fact', 'tried', 'decision', 'concern', 'goal'] as const
const VALID_TOPICS = ['pricing', 'staff', 'inventory', 'marketing', 'customers', 'suppliers', 'hours', 'expansion', 'compliance', 'cashflow'] as const

export default function AriaMemoryPage() {
  const [origins, setOrigins] = useState<Record<string, RuleOrigin>>({})
  const [memories, setMemories] = useState<Memory[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formKind, setFormKind] = useState<typeof VALID_KINDS[number]>('fact')
  const [formTopic, setFormTopic] = useState('')
  const [formContent, setFormContent] = useState('')
  const formRef = useRef<HTMLTextAreaElement>(null)
  // PARITY-FEAT-1 P4 — paused memories, inline edit, the sensitive opt-in, and honest read errors.
  const [paused, setPaused] = useState<Memory[] | null>([])
  const [readError, setReadError] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [rowNote, setRowNote] = useState<string | null>(null)
  const [sensitiveOptIn, setSensitiveOptIn] = useState<boolean | null>(null)
  const [memoryOn, setMemoryOn] = useState<boolean | null>(null)

  // M35 — what to ask about, what links to what, and what has gone quiet.
  const [check, setCheck] = useState<string[]>([])
  const [links, setLinks] = useState<Record<string, string[]>>({})
  const [quiet, setQuiet] = useState<string[]>([])

  const patchMemory = async (id: string, body: Record<string, unknown>, done: string) => {
    setRowNote(null)
    const res = await fetch('/api/aria/memory', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body }) })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) { setRowNote(j.error ?? 'Your change was not saved.'); return false }
    setRowNote(done)
    load()
    return true
  }

  const load = () => {
    setLoading(true)
    fetch('/api/aria/memory')
      .then(r => r.json())
      .then(d => { setMemories(d.memories ?? []); setOrigins(d.origins ?? {}); setCheck(d.check ?? []); setLinks(d.related ?? {}); setQuiet(d.quiet ?? []); setPaused(d.paused === null ? null : (d.paused ?? [])); setReadError(d.read_error === true); setLoading(false) })
      .catch(() => { setReadError(true); setLoading(false) })
  }

  useEffect(() => { load() }, [])

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this memory? Aria will no longer recall this in future conversations.')) return
    const res = await fetch(`/api/aria/memory?id=${id}&reason=owner_deleted`, { method: 'DELETE' })
    if (res.ok) load()
    else setRowNote('Aria could not forget that. Try again.')   // PARITY-FEAT-1 P4 — a failure says so
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formContent.trim()) return
    setSaving(true)
    const res = await saveFetch('/api/aria/memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: formContent.trim(), kind: formKind, topic: formTopic || null, importance: 7 }),
    })
    setSaving(false)
    if (res.ok) {
      setFormContent('')
      setFormKind('fact')
      setFormTopic('')
      setShowForm(false)
      load()
    }
  }

  const filtered = filter ? memories.filter(m => m.kind === filter) : memories
  const counts: Record<string, number> = {}
  for (const m of memories) counts[m.kind] = (counts[m.kind] ?? 0) + 1

  return (
    <div className="p-6 m-pad max-w-5xl space-y-6" style={{ color: 'var(--text-primary, #E8EDE7)' }}>
      <header>
        <h1 className="text-2xl font-medium">What Aria remembers</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
          Aria builds memory from your conversations. These facts get injected into every chat so responses stay personal.
          Delete anything that's wrong — Aria won't recall it again.
        </p>
      </header>

      {/* PARITY-FEAT-1 P2 — pause memory / sensitive topics (aria_privacy_settings). */}
      <MemoryPrivacySwitches onChange={st => { setSensitiveOptIn(st.sensitive_opt_in); setMemoryOn(st.memory_enabled) }} />

      {/* FEEDBACK-LEARN-1 P2 — house rules Aria suggests from repeated 👎s; nothing applies until confirmed. */}
      <RuleSuggestions onDecided={load} />

      {/* S3-2 — what the till already shows, drafted as rules for the owner to say yes or no to. */}
      <RuleDrafts onSaved={load} />

      {/* M35 — "Still true?": three at most. Yes starts its age again; only the owner's own Forget removes one. */}
      {check.some(id => memories.some(m => m.id === id)) && (
        <section className="space-y-2" aria-label="Still true?">
          <h2 className="text-sm font-medium">Still true?</h2>
          <p className="text-xs" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>Aria has not heard about these for a long time, so it leans on them less.</p>
          {check.flatMap(id => memories.find(m => m.id === id) ?? []).map(m => (
            <div key={m.id} className="rounded-xl p-4" style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
              <p className="text-sm leading-relaxed" style={{ overflowWrap: 'anywhere' }}>{m.content}</p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>From {new Date(m.owner_edited_at ?? m.created_at).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })}</p>
              <div className="flex gap-2 mt-3 m-wrap">
                <button type="button" onClick={() => void patchMemory(m.id, { still_true: true }, 'Good. Aria will keep using it.')} className="text-sm px-4 rounded-lg" style={{ minHeight: 44, background: '#2D5240', color: '#fff' }}>Yes</button>
                <button type="button" onClick={() => { setEditId(m.id); setEditText(m.content); setFilter(''); setTimeout(() => document.getElementById('memory-' + m.id)?.scrollIntoView({ block: 'center' }), 50) }} className="text-sm px-4 rounded-lg" style={{ minHeight: 44, border: '1px solid var(--divider, rgba(232,237,231,0.12))' }}>Change it</button>
                <button type="button" onClick={() => void handleDelete(m.id)} className="text-sm px-4 rounded-lg" style={{ minHeight: 44, border: '1px solid var(--divider, rgba(232,237,231,0.12))' }}>No, forget it</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* PARITY-FEAT-1 P4 — where this page sits among Aria's other things that persist. */}
      <div className="flex gap-3 text-xs m-wrap">
        <Link href="/dashboard/aria/goals" style={{ color: '#7FB897' }}>Goals</Link>
        <Link href="/dashboard/aria/files" style={{ color: '#7FB897' }}>Your files</Link>
      </div>
      {rowNote && <p role="status" className="text-xs" style={{ color: 'var(--text-secondary)' }}>{rowNote}</p>}
      {memoryOn === false && (
        <p className="text-xs" style={{ color: '#EF9F27' }}>Memory is paused: Aria isn’t using any of these right now.</p>
      )}

      {/* Add memory form */}
      {showForm ? (
        <form onSubmit={handleAdd} className="rounded-xl p-4 space-y-3" style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid rgba(127,184,151,0.25)' }}>
          <div className="flex gap-2">
            <select value={formKind} onChange={e => setFormKind(e.target.value as typeof VALID_KINDS[number])}
              className="text-xs rounded-lg px-2 py-1.5 bg-transparent capitalize"
              style={{ border: '1px solid var(--divider, rgba(232,237,231,0.12))', color: 'var(--text-primary, #E8EDE7)' }}>
              {VALID_KINDS.map(k => <option key={k} value={k} style={{ background: '#1A2620' }}>{k}</option>)}
            </select>
            <select value={formTopic} onChange={e => setFormTopic(e.target.value)}
              className="text-xs rounded-lg px-2 py-1.5 bg-transparent"
              style={{ border: '1px solid var(--divider, rgba(232,237,231,0.12))', color: 'var(--text-primary, #E8EDE7)' }}>
              <option value="" style={{ background: '#1A2620' }}>no topic</option>
              {VALID_TOPICS.map(t => <option key={t} value={t} style={{ background: '#1A2620' }}>{t}</option>)}
            </select>
          </div>
          <textarea ref={formRef} value={formContent} onChange={e => setFormContent(e.target.value)}
            rows={2} maxLength={500} autoFocus
            placeholder="e.g. Owner prefers weekly reports over daily alerts"
            className="w-full text-sm rounded-lg px-3 py-2 resize-none bg-transparent"
            style={{ border: '1px solid var(--divider, rgba(232,237,231,0.12))', color: 'var(--text-primary, #E8EDE7)', outline: 'none' }} />
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setShowForm(false)}
              className="text-xs px-3 py-1.5 rounded-lg transition-colors"
              style={{ color: 'var(--text-secondary)', border: '1px solid var(--divider)' }}>Cancel</button>
            <button type="submit" disabled={saving || !formContent.trim()}
              className="text-xs px-3 py-1.5 rounded-lg font-medium transition-colors disabled:opacity-50"
              style={{ background: '#2D5240', color: '#9AD0B2', border: '1px solid rgba(127,184,151,0.3)' }}>
              {saving ? 'Saving…' : 'Save memory'}
            </button>
          </div>
        </form>
      ) : (
        <button onClick={() => { setShowForm(true); setTimeout(() => formRef.current?.focus(), 50) }}
          className="self-start text-xs px-3 py-1.5 rounded-lg transition-colors"
          style={{ color: '#7FB897', border: '1px solid rgba(127,184,151,0.3)', background: 'rgba(127,184,151,0.06)' }}>
          + Add memory
        </button>
      )}

      <MemoryTools memories={memories} onChanged={load} />

      {/* Kind filter pills */}
      <div className="flex gap-2 flex-wrap">
        <button onClick={() => setFilter('')}
          className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${filter === '' ? 'bg-[#2D5240] text-[#7FB897]' : 'bg-[rgba(255,255,255,0.06)] hover:bg-[rgba(255,255,255,0.1)]'}`}
          style={{ border: filter === '' ? '1px solid rgba(127,184,151,0.4)' : '1px solid transparent', color: filter === '' ? '#7FB897' : 'var(--text-secondary, #A8B5A8)' }}>
          All ({memories.length})
        </button>
        {KINDS.map(k => {
          if (!counts[k]) return null
          const c = KIND_COLOURS[k]
          return (
            <button key={k} onClick={() => setFilter(filter === k ? '' : k)}
              className="px-3 py-1 rounded-full text-xs font-medium transition-colors capitalize"
              style={{ background: filter === k ? '#2D5240' : c.bg, color: filter === k ? '#9AD0B2' : c.text, border: `1px solid ${filter === k ? 'rgba(127,184,151,0.4)' : 'transparent'}` }}>
              {k} ({counts[k]})
            </button>
          )
        })}
      </div>

      {loading && <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</p>}

      {!loading && readError && (
        <div role="alert" className="rounded-xl p-4 text-sm" style={{ background: 'rgba(248,113,113,0.06)', border: '1px solid rgba(248,113,113,0.3)' }}>
          What Aria remembers could not be read just now — this is not an empty memory. <button onClick={load} style={{ color: '#7FB897', textDecoration: 'underline' }}>Retry</button>
        </div>
      )}

      {!loading && !readError && filtered.length === 0 && (
        <div className="rounded-xl p-10 text-center" style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
          <p className="text-sm" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
            {memories.length === 0
              ? "Aria hasn't built any memories yet. Have a few conversations and Aria will start remembering what matters."
              : 'No memories of this kind yet.'}
          </p>
        </div>
      )}

      <div className="space-y-2">
        {filtered.map(m => {
          const c = KIND_COLOURS[m.kind] ?? { bg: 'rgba(255,255,255,0.04)', text: 'var(--text-secondary)' }
          return (
            <div key={m.id} id={'memory-' + m.id} className="rounded-xl p-4" style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
              <div className="flex items-start gap-3">
                <div className="flex flex-col items-center gap-1 flex-shrink-0 pt-0.5">
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium capitalize" style={{ background: c.bg, color: c.text }}>{m.kind}</span>
                  {m.topic && <span className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>{m.topic}</span>}
                </div>
                <div className="flex-1" style={{ minWidth: 0 }}>
                  {editId === m.id ? (
                    <form onSubmit={async e => { e.preventDefault(); if (await patchMemory(m.id, { content: editText }, 'Saved in your words.')) setEditId(null) }} className="space-y-2">
                      <textarea value={editText} onChange={e => setEditText(e.target.value)} rows={2} maxLength={500} autoFocus aria-label="Edit memory"
                        className="w-full text-sm rounded-lg px-3 py-2 resize-none bg-transparent"
                        style={{ border: '1px solid var(--divider, rgba(232,237,231,0.12))', color: 'var(--text-primary, #E8EDE7)', outline: 'none' }} />
                      <div className="flex gap-2 justify-end">
                        <button type="button" onClick={() => setEditId(null)} className="text-xs px-3 py-1.5 rounded-lg" style={{ color: 'var(--text-secondary)', border: '1px solid var(--divider)' }}>Cancel</button>
                        <button type="submit" disabled={editText.trim().length < 5} className="text-xs px-3 py-1.5 rounded-lg font-medium disabled:opacity-50" style={{ background: '#2D5240', color: '#9AD0B2', border: '1px solid rgba(127,184,151,0.3)' }}>Save</button>
                        {/* S8a — the correction becomes the rule: the old words are kept in its history and no longer used. */}
                        {m.kind !== 'house_rule' && <button type="button" disabled={editText.trim().length < 5} onClick={async () => { if (await patchMemory(m.id, { content: editText, as_rule: true }, 'Saved as a house rule. Aria follows it from now on, and no longer uses the old words.')) setEditId(null) }} className="text-xs px-3 py-1.5 rounded-lg font-medium disabled:opacity-50" style={{ minHeight: 44, color: 'var(--text-primary, #E8EDE7)', border: '1px solid var(--divider)' }}>Make it a rule</button>}
                      </div>
                    </form>
                  ) : (
                  <p className="text-sm leading-relaxed" style={{ overflowWrap: 'anywhere' }}>{m.content}</p>
                  )}
                  {/* PARITY-FEAT-1 P4 — sensitivity, owner edits, meaning-recall, and where it came from. */}
                  <div className="mt-1 flex gap-2 text-xs m-wrap" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
                    {m.sensitivity === 'sensitive' && (
                      <span style={{ color: '#EF9F27' }}>{sensitiveOptIn ? 'sensitive' : 'sensitive — not used (sensitive topics are off)'}</span>
                    )}
                    {m.owner_edited_at && <span>checked by you</span>}
                    {quiet.includes(m.id) && <span>old, used less</span>}
                    {m.embedding_model && <span>recalled by meaning</span>}
                    {m.source_conversation_id && !origins[m.id] && <Link href={'/dashboard/ask-aria?c=' + encodeURIComponent(m.source_conversation_id)} style={{ color: '#7FB897' }}>from a chat</Link>}
                  </div>
                  <RuleOriginLine o={origins[m.id]} color="var(--text-secondary, #A8B5A8)" />
                  {(links[m.id] ?? []).some(id => memories.some(x => x.id === id)) && (
                    <details className="mt-1 text-xs" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
                      <summary style={{ cursor: 'pointer', padding: '8px 0' }}>Goes with {links[m.id].length} other{links[m.id].length === 1 ? '' : 's'}</summary>
                      <ul style={{ margin: 0, paddingLeft: 16, listStyle: 'disc' }}>{links[m.id].flatMap(id => memories.find(x => x.id === id) ?? []).map(x => <li key={x.id} style={{ overflowWrap: 'anywhere', padding: '2px 0' }}>{x.content}</li>)}</ul>
                    </details>
                  )}
                  <div className="mt-1.5 flex flex-wrap gap-3 text-xs" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
                    <span>importance {m.importance}/10</span>
                    <span>·</span>
                    <span>confidence {Math.round(m.confidence * 100)}%</span>
                    <span>·</span>
                    <span>used {m.reference_count} {m.reference_count === 1 ? 'time' : 'times'}</span>
                    <span>·</span>
                    <span>{new Date(m.created_at).toLocaleDateString('en-AU')}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                <button onClick={() => { setEditId(m.id); setEditText(m.content) }}
                  className="text-xs px-2 py-1 rounded-lg" style={{ color: 'var(--text-secondary)', border: '1px solid var(--divider)' }}>Edit</button>
                <button onClick={() => void patchMemory(m.id, { paused: true }, 'Paused — Aria won’t use it until you resume it.')}
                  className="text-xs px-2 py-1 rounded-lg" style={{ color: 'var(--text-secondary)', border: '1px solid var(--divider)' }}>Pause</button>
                <button onClick={() => handleDelete(m.id)}
                  className="text-xs px-2 py-1 rounded-lg transition-colors"
                  style={{ color: 'var(--text-secondary)', border: '1px solid var(--divider)' }}
                  onMouseEnter={e => (e.currentTarget.style.color = '#ef4444')}
                  onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-secondary)')}>
                  Forget
                </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* PARITY-FEAT-1 P4 — memories the owner paused: kept, not used, one tap to resume. */}
      {paused === null && <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Paused memories could not be read.</p>}
      {paused && paused.length > 0 && (
        <section className="space-y-2" aria-label="Paused memories">
          <h2 className="text-sm font-medium">Paused ({paused.length})</h2>
          {paused.map(m => (
            <div key={m.id} className="rounded-xl p-3 flex gap-3 items-start m-wrap" style={{ background: 'var(--bg-elevated, #1A2620)', opacity: 0.75 }}>
              <p className="text-sm flex-1" style={{ minWidth: 160, overflowWrap: 'anywhere' }}>{m.content}</p>
              <button onClick={() => void patchMemory(m.id, { paused: false }, 'Resumed — Aria uses it again.')}
                className="text-xs px-2 py-1 rounded-lg" style={{ color: '#7FB897', border: '1px solid rgba(127,184,151,0.3)' }}>Resume</button>
              <button onClick={() => handleDelete(m.id)}
                className="text-xs px-2 py-1 rounded-lg" style={{ color: 'var(--text-secondary)', border: '1px solid var(--divider)' }}>Forget</button>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
