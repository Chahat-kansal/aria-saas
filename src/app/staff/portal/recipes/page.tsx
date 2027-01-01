'use client'
/** TEAM-2 — recipes: how to make each one, and asking to be signed off on it. No prices, and nothing about allergens. */
import { useCallback, useEffect, useState } from 'react'
import type { RecipeView } from '@/lib/staff/team-papers-store'
import { Btn, Card, dayOf, Empty, Failed, FIELD, fs, Label, Note, PageTop, send, Skeleton, T } from '@/components/staff-app/ui'

const URL = '/api/staff/portal/recipes', WORDS = { not_started: 'Not signed off yet', in_progress: 'Have another go', needs_review: 'Waiting for your manager to watch', completed: 'Signed off' } as const
const text = { fontSize: fs(15), color: T.ink, lineHeight: 1.5, margin: '10px 0 0' } as const

function One({ r, onDone }: { r: RecipeView; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const ask = async () => { setBusy(true); setErr(''); const x = await send(URL, 'POST', { recipe_id: r.id }); setBusy(false); if (x.ok) await onDone(); else setErr(x.error) }
  return (
    <Card style={{ marginBottom: 10 }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} style={{ display: 'flex', width: '100%', minHeight: 48, justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 0, background: 'none', border: 'none', textAlign: 'start', fontFamily: 'inherit', cursor: 'pointer' }}>
        <span style={{ minWidth: 0 }}><b style={{ display: 'block', fontSize: fs(16), color: T.ink, overflowWrap: 'anywhere' }}>{r.name}</b><span style={{ fontSize: fs(14), color: r.status === 'completed' ? T.deep : r.status === 'not_started' ? T.muted : T.amber }}>{r.status === 'completed' ? '✓ ' : ''}{WORDS[r.status]}{r.signed_on ? `, ${dayOf(r.signed_on)}` : ''}</span></span><span aria-hidden="true" style={{ color: T.muted, fontSize: fs(20) }}>{open ? '−' : '+'}</span>
      </button>
      {r.said && <Note tone="warn">Your manager said: {r.said}</Note>}
      {open && <>
        {(r.serves || r.minutes) && <p style={{ ...text, color: T.muted }}>{[r.serves ? `Makes ${r.serves}` : '', r.minutes ? `${r.minutes} minutes` : ''].filter(Boolean).join(', ')}</p>}
        {r.ingredients.length ? <ul style={{ ...text, paddingInlineStart: 20 }}>{r.ingredients.map((x, i) => <li key={i} style={{ marginBottom: 4 }}><b>{x.amount}</b> {x.name}{x.notes ? `, ${x.notes}` : ''}</li>)}</ul> : <p style={{ ...text, color: T.muted }}>No ingredients are listed.</p>}
        {r.notes && <p style={{ ...text, whiteSpace: 'pre-wrap' }}>{r.notes}</p>}
        {(r.status === 'not_started' || r.status === 'in_progress') && <Btn style={{ width: '100%', marginTop: 14 }} busy={busy} onClick={() => void ask()}>I can make this. Watch me</Btn>}
      </>}
      {err && <Note>{err}</Note>}
    </Card>
  )
}
export default function RecipesPage() {
  const [d, setD] = useState<{ on: boolean; recipes: RecipeView[] } | null>(null), [failed, setFailed] = useState(false), [q, setQ] = useState('')
  const load = useCallback(async () => { try { const r = await fetch(URL); if (!r.ok) throw new Error(); setD(await r.json() as typeof d); setFailed(false) } catch { setFailed(true) } }, [])
  useEffect(() => { void load(); const want = new URLSearchParams(window.location.search).get('q'); if (want) setQ(want) }, [load])
  const list = (d?.recipes ?? []).filter(r => r.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div>
      <PageTop title="Recipes" sub="How to make it, and what you are signed off on" />
      {failed && <Failed what="The recipes" onTry={() => void load()} />}
      {!d ? !failed && <Skeleton blocks={[60, 72, 72, 72]} /> : !d.on ? <Empty title="Your workplace has not opened its recipes in this app." /> : !d.recipes.length ? <Empty title="No recipes have been written down yet." /> : <>
        <Note tone="warn">This page does not show allergens. Check the allergen record at work before you answer a customer.</Note>
        <div style={{ marginBottom: 14 }}><Label text="Find a recipe"><input type="search" value={q} onChange={e => setQ(e.target.value)} style={FIELD} /></Label></div>
        {list.map(r => <One key={r.id} r={r} onDone={load} />)}
        {!list.length && <p style={{ ...text, color: T.muted }}>Nothing by that name.</p>}
      </>}
    </div>
  )
}
