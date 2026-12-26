'use client'
import { useEffect, useRef, useState } from 'react'
import type { OwnerDecision } from '@/lib/owner-app/decisions'
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'

/** CANOPY-OS-1 — Aria is part of the system, not an app beside it: she opens from the orb, brings the one thing that needs you, and light runs from her to the windows in use. */
export default function Aria({ businessId, onAsk, onOpen, onClose }: { businessId: string | null; onAsk: (q: string) => void; onOpen: (route: string, name: string) => void; onClose: () => void }) {
  const [q, setQ] = useState(''), [wait, setWait] = useState<OwnerDecision[] | null>(null), [skip, setSkip] = useState(0), [busy, setBusy] = useState(false), [said, setSaid] = useState('')
  const read = useReader(), box = useRef<HTMLInputElement>(null)
  useEffect(() => { box.current?.focus() }, [])
  useEffect(() => { if (!businessId) return; let on = true; read<{ decisions?: OwnerDecision[] }>(`/api/owner/decisions?business_id=${businessId}&status=waiting`, { fresh: true }).then(d => { if (on) setWait(d.decisions ?? []) }, () => { if (on) { setWait([]); setSaid('I couldn’t read what’s waiting just now.') } }); return () => { on = false } }, [businessId, read])
  const top = wait?.[skip] ?? null
  async function answer(action: 'approve' | 'decline') {
    if (!top || busy) return
    setBusy(true)
    const r = await saveFetch('/api/owner/decisions', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, id: top.id, action }) })
    const j = await r.json().catch(() => null) as { error?: string; requires_stepup?: boolean } | null
    setBusy(false)
    if (r.ok) { setWait(l => (l ?? []).filter(x => x.id !== top.id)); setSaid(action === 'approve' ? 'Done.' : 'Okay, I’ve dropped it.'); return }
    if (j?.error === 'not_waiting') { setWait(l => (l ?? []).filter(x => x.id !== top.id)); setSaid('That one was already answered.'); return }
    setSaid('That didn’t go through. Open it to see why.')
  }
  return <section className="os-aria" role="dialog" aria-label="Aria" onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
    {said && <p role="status" className="os-aria-said">{said}</p>}
    {top ? <><p className="os-aria-top">{top.title ?? 'Something needs your say'}</p>{(top.aria_reason || top.subtitle) && <p className="os-aria-why">{top.aria_reason ?? top.subtitle}</p>}
      <div className="cn-row">{top.requires_stepup ? <button className="os-btn os-hot" onClick={() => onOpen('/dashboard/approvals', 'Approvals')}>Check and approve</button> : <button className="os-btn os-hot" disabled={busy} onClick={() => void answer('approve')}>{busy ? 'One moment…' : 'Yes, do it'}</button>}
        <button className="os-btn" disabled={busy} onClick={() => void answer('decline')}>No</button>
        {wait && wait.length > skip + 1 && <button className="os-link" onClick={() => { setSkip(s => s + 1); setSaid('') }}>Next of {wait.length}</button>}</div></>
      : !said && <p className="os-aria-top">{wait === null ? 'One moment…' : 'Nothing needs you. What can I do?'}</p>}
    <form onSubmit={e => { e.preventDefault(); if (q.trim()) onAsk(q.trim()) }}><input ref={box} value={q} onChange={e => setQ(e.target.value)} placeholder="Ask or tell Aria anything" aria-label="Ask or tell Aria anything" maxLength={600} /></form>
  </section>
}
