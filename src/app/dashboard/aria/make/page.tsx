'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'

/**
 * PARITY-7/8 — "Make": plan boards, live numbers and tools in one place. Each list is this business's
 * own (server-scoped). Making a board or a tool takes one short request; live numbers need no AI.
 */
type Item = { id: string; title: string; status: string; status_note: string | null; created_at: string }
const C = { ink: '#101828', muted: '#475467', forest: '#2D5240', border: 'rgba(16,24,40,0.12)', surface: '#F1F4EF', warn: '#8A4B08' }

const SECTIONS = [
  { key: 'boards', api: '/api/aria/boards', list: 'boards', href: '/dashboard/aria/boards/', title: 'Plan boards', blurb: 'Sticky notes in columns. Aria drafts one, you move things around.', placeholder: 'e.g. Plan the Christmas week', examples: ['Plan the Christmas week', 'New menu launch in March', 'Opening a second counter'], blank: true },
  { key: 'live', api: '/api/aria/live', list: 'dashboards', href: '/dashboard/aria/live/', title: 'Live numbers', blurb: 'Your recorded figures, re-read every time you open it. Each one says where it came from.', placeholder: 'e.g. sales and labour', examples: ['Sales today and this week', 'Labour and wages', 'Stock'], blank: false },
  { key: 'apps', api: '/api/aria/mini-apps', list: 'apps', href: '/dashboard/aria/mini-apps/', title: 'Tools', blurb: 'Little apps that work things out and keep a log — saved to your business.', placeholder: 'e.g. a waste log', examples: ['A tip-split calculator by hours worked', 'A waste log with the cost of each item', 'A fridge temperature check sheet'], blank: false },
] as const

function Section({ s }: { s: typeof SECTIONS[number] }) {
  const [items, setItems] = useState<Item[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  async function load() {
    const r = await fetch(s.api, { cache: 'no-store' })
    const j = await r.json().catch(() => ({})) as Record<string, Item[] | string>
    if (r.ok) setItems((j[s.list] as Item[]) ?? []); else setMsg((j.error as string) ?? 'Could not load.')
  }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  async function make(body: Record<string, string>) {
    setBusy(true); setMsg('')
    try {
      const r = await fetch(s.api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({})) as { id?: string; error?: string }
      if (!r.ok || !j.id) { setMsg(j.error ?? 'That did not go through.'); return }
      window.location.href = s.href + j.id
    } finally { setBusy(false) }
  }
  return (
    <section style={{ background: '#fff', border: '1px solid ' + C.border, borderRadius: 16, padding: 16, marginBottom: 16 }}>
      <h2 style={{ fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontSize: 22, color: C.forest }}>{s.title}</h2>
      <p style={{ fontSize: 13, color: C.muted, margin: '4px 0 10px' }}>{s.blurb}</p>
      <form className="flex gap-2 flex-wrap" onSubmit={e => { e.preventDefault(); if (text.trim().length >= 2) void make({ request: text.trim() }) }}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder={s.placeholder} aria-label={s.title + ' request'} style={{ flex: '1 1 220px', minHeight: 44, borderRadius: 10, border: '1px solid ' + C.border, padding: '0 12px', fontSize: 15 }} />
        <button type="submit" disabled={busy || text.trim().length < 2} style={{ minHeight: 44, borderRadius: 10, padding: '0 16px', background: C.forest, color: '#fff', fontWeight: 600 }}>{busy ? 'Making…' : 'Make it'}</button>
        {s.blank && <button type="button" disabled={busy} onClick={() => make({ title: text.trim() || 'Plan board' })} style={{ minHeight: 44, borderRadius: 10, padding: '0 14px', border: '1px solid ' + C.border, background: '#fff', color: C.ink }}>Blank board</button>}
      </form>
      <div className="flex gap-2 flex-wrap" style={{ marginTop: 8 }}>
        {s.examples.map(x => <button key={x} type="button" onClick={() => setText(x)} style={{ minHeight: 44, borderRadius: 22, padding: '0 14px', background: C.surface, fontSize: 13, color: C.ink }}>{x}</button>)}
      </div>
      {msg && <div style={{ color: C.warn, fontSize: 13, marginTop: 8 }}>{msg}</div>}
      {items.length > 0 && (
        <ul style={{ marginTop: 12 }}>
          {items.map(i => (
            <li key={i.id}><Link href={s.href + i.id} className="flex justify-between items-center" style={{ minHeight: 44, borderTop: '1px solid ' + C.border, padding: '6px 2px', color: C.ink, fontSize: 14 }}>
              <span>{i.title}</span><span style={{ fontSize: 12, color: i.status === 'ready' ? C.muted : C.warn }}>{i.status === 'generating' ? 'Making…' : i.status === 'ready' ? new Date(i.created_at).toLocaleDateString('en-AU') : i.status}</span>
            </Link></li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default function MakePage() {
  return (
    // The dashboard behind this page is dark and these words are dark too: it needs its own paper.
    <div style={{ background: '#FAF9F5', minHeight: '100%' }}><main style={{ maxWidth: 760, margin: '0 auto', padding: '20px 14px 60px' }}>
      <h1 style={{ fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontSize: 30, color: C.forest }}>Make</h1>
      <p style={{ fontSize: 14, color: C.muted, marginBottom: 16 }}>Boards, live numbers and tools for your business. Signs, menus, posters and reels are made in Ask Aria — say &ldquo;make me an A-frame sign&rdquo; or &ldquo;make a reel of this week in numbers&rdquo;.</p>
      {SECTIONS.map(s => <Section key={s.key} s={s} />)}
    </main></div>
  )
}
