'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ToolAppFrame } from '@/components/aria/ToolAppFrame'

// PARITY-8 P5 (C13/C14) — one tool, full screen, with its saved entries; CSV export; "Change this".
type A = { id: string; title: string; status: string; status_note: string | null; html: string | null; layout?: string | null }
const C = { muted: '#475467', forest: '#2D5240', border: 'rgba(16,24,40,0.12)', warn: '#8A4B08' }

export default function MiniAppPage({ params }: { params: { id: string } }) {
  const [a, setA] = useState<A | null>(null)
  const [err, setErr] = useState('')
  const [ask, setAsk] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() {
    const r = await fetch('/api/aria/artifacts/' + encodeURIComponent(params.id), { cache: 'no-store' })
    const j = await r.json().catch(() => ({})) as { artifact?: A; error?: string }
    if (!r.ok || !j.artifact) { setErr(j.error ?? 'This tool is not available.'); return null }
    setA(j.artifact); return j.artifact
  }
  useEffect(() => {
    let alive = true, n = 0
    const tick = async () => { const x = await load(); n++; if (alive && x && x.status === 'generating' && n < 80) setTimeout(tick, 3000) }
    void tick(); return () => { alive = false }
  }, [params.id]) // eslint-disable-line react-hooks/exhaustive-deps
  async function change() {
    setBusy(true)
    try {
      const r = await fetch('/api/aria/artifacts/' + encodeURIComponent(params.id) + '/edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instruction: ask.trim() }) })
      const j = await r.json().catch(() => ({})) as { error?: string; status?: string; status_note?: string | null }
      if (!r.ok) setErr(j.error ?? 'That did not go through.'); else { setAsk(''); setErr(j.status === 'failed' ? 'Aria could not change it: ' + (j.status_note ?? '') : ''); await load() }
    } finally { setBusy(false) }
  }
  return (
    // The dashboard behind this page is dark and these words are dark too: it needs its own paper.
    <div style={{ background: '#FAF9F5', minHeight: '100%' }}><main style={{ maxWidth: 820, margin: '0 auto', padding: '12px 10px 60px' }}>
      <div className="flex justify-between items-center flex-wrap gap-2">
        <Link href="/dashboard/aria/make" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 13, color: C.muted }}>← All tools</Link>
        <a href={'/api/aria/mini-apps/' + encodeURIComponent(params.id) + '/kv?format=csv'} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 14px', border: '1px solid ' + C.border, borderRadius: 10, fontSize: 13 }}>Download entries (CSV)</a>
      </div>
      {err && <div style={{ color: C.warn, fontSize: 13, margin: '8px 0' }}>{err}</div>}
      {a?.status === 'generating' && <p style={{ color: C.muted, padding: 16 }}>Aria is building your tool…</p>}
      {a && a.status !== 'generating' && a.status_note && <p style={{ fontSize: 12, color: a.status === 'ready' ? C.muted : C.warn, margin: '6px 0' }}>{a.status_note}</p>}
      {a?.html && a.status !== 'generating' && <div style={{ borderRadius: 16, overflow: 'hidden', border: '1px solid ' + C.border }}><ToolAppFrame appId={params.id} html={a.html} title={a.title} height={720} /></div>}
      {a && a.status !== 'generating' && (
        <form className="flex gap-2" style={{ marginTop: 12 }} onSubmit={e => { e.preventDefault(); if (ask.trim().length > 1) void change() }}>
          <input value={ask} onChange={e => setAsk(e.target.value)} placeholder="Change this… e.g. “add a column for who checked it”" aria-label="Change this tool" disabled={busy}
            style={{ flex: 1, minHeight: 44, borderRadius: 10, border: '1px solid ' + C.border, padding: '0 12px', fontSize: 14 }} />
          <button type="submit" disabled={busy || ask.trim().length < 2} style={{ minHeight: 44, borderRadius: 10, padding: '0 16px', background: C.forest, color: '#fff' }}>{busy ? 'Changing…' : 'Change'}</button>
        </form>
      )}
      <p style={{ fontSize: 11, color: C.muted, marginTop: 8 }}>Saved entries stay with this tool and can&apos;t be deleted — a log is a record. Changing the tool keeps them.</p>
    </main></div>
  )
}
