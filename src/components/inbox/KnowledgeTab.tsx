'use client'
import { useCallback, useEffect, useState } from 'react'
import { T, Btn, Card, inputStyle, api } from './ui'
import type { KbEntry, KbHit } from '@/lib/inbox/kb'

// INBOX-1 P5 — the knowledge base: paste your FAQs and policies; Aria quotes them in drafts and
// auto-replies, alongside the live menu, stock, hours and bookings. Your Website chat FAQs are included.

export default function KnowledgeTab() {
  const [entries, setEntries] = useState<KbEntry[] | null>(null)
  const [max, setMax] = useState(200)
  const [edit, setEdit] = useState<{ id: string | null; title: string; body: string } | null>(null)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<KbHit[] | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    try { const r = await api<{ entries: KbEntry[]; max: number }>('/api/inbox/kb'); setEntries(r.entries); setMax(r.max) } catch (e) { setMsg((e as Error).message) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function save() {
    if (!edit) return
    setBusy(true); setMsg(null)
    try { await api('/api/inbox/kb', { method: 'PUT', json: edit }); setEdit(null); await load() } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }
  async function remove(e: KbEntry) {
    if (!window.confirm('Remove “' + e.title + '” from the knowledge base?')) return
    try { await api('/api/inbox/kb', { method: 'DELETE', json: { id: e.id } }); await load() } catch (er) { setMsg((er as Error).message) }
  }
  async function test() {
    if (!q.trim()) return
    try { setHits((await api<{ hits: KbHit[] }>('/api/inbox/kb?q=' + encodeURIComponent(q))).hits) } catch (e) { setMsg((e as Error).message) }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 760 }}>
      <Card>
        <div style={{ fontSize: 13, color: T.body }}>
          Paste anything customers ask about — delivery areas, catering minimums, parking, refunds, function rooms. Aria quotes it in drafts.
          Prices, stock and allergens always come from your live menu and products, never from here.
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <Btn primary onClick={() => setEdit({ id: null, title: '', body: '' })} disabled={(entries?.length ?? 0) >= max}>＋ Add an answer</Btn>
          <span style={{ fontSize: 12, color: T.soft, alignSelf: 'center' }}>{entries?.length ?? 0} of {max}</span>
        </div>
      </Card>
      {edit && (
        <Card style={{ display: 'grid', gap: 8 }}>
          <input aria-label="Question or topic" placeholder="e.g. Do you deliver catering?" value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })} style={inputStyle} />
          <textarea aria-label="Answer" rows={6} maxLength={8000} placeholder="Your answer, in your words" value={edit.body} onChange={e => setEdit({ ...edit, body: e.target.value })} style={{ ...inputStyle, minHeight: 140 }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn primary disabled={busy || !edit.title.trim() || !edit.body.trim()} onClick={() => void save()}>Save</Btn>
            <Btn onClick={() => setEdit(null)}>Cancel</Btn>
          </div>
        </Card>
      )}
      {msg && <div style={{ color: T.warn, fontSize: 13 }}>{msg}</div>}
      {entries?.map(e => (
        <Card key={e.id}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700 }}>{e.title}</div>
              <div style={{ fontSize: 13, color: T.body, whiteSpace: 'pre-wrap', marginTop: 4 }}>{e.body.length > 280 ? e.body.slice(0, 280) + '…' : e.body}</div>
            </div>
            <Btn small onClick={() => setEdit({ id: e.id, title: e.title, body: e.body })}>Edit</Btn>
            <Btn small danger onClick={() => void remove(e)}>✕</Btn>
          </div>
        </Card>
      ))}
      <Card>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>Try it: what would Aria find?</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input aria-label="Test question" placeholder="e.g. can you deliver to Footscray?" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void test() }} style={inputStyle} />
          <Btn onClick={() => void test()}>Search</Btn>
        </div>
        {hits && hits.length === 0 && <div style={{ fontSize: 13, color: T.soft, marginTop: 8 }}>Nothing matches — Aria would say a team member will confirm.</div>}
        {hits?.map(h => (
          <div key={h.id} style={{ fontSize: 13, marginTop: 8, color: T.body }}>
            <b>{h.title}</b> <span style={{ color: T.soft }}>({h.source === 'faq' ? 'Website chat FAQ' : 'knowledge base'})</span><br />{h.body.slice(0, 200)}
          </div>
        ))}
      </Card>
    </div>
  )
}
