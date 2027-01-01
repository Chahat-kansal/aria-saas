'use client'
/** TEAM-3 — the shop handbook on a staff member's phone, and anything their manager has asked them to bring. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Btn, Card, dayOf, Empty, Failed, fs, Note, PageTop, send, Skeleton, T, Title } from '@/components/staff-app/ui'

interface Page { id: string; title: string; body: string; v: number; hash: string | null; must_read: boolean; read_at: string | null; changed: boolean }
interface Data { pages: Page[]; asks: Array<{ id: string; what: string }> }
export default function StaffHandbookPage() {
  const [d, setD] = useState<Data | null | 'failed'>(null), [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const load = useCallback(async () => { try { const r = await fetch('/api/staff/portal/handbook'); if (!r.ok) throw new Error(); setD(await r.json() as Data) } catch { setD(v => (v && v !== 'failed' ? v : 'failed')) } }, [])
  useEffect(() => { void load() }, [load])
  // M217 — an answer links to the page it came from, opened.
  useEffect(() => { const p = new URLSearchParams(window.location.search).get('page'); if (p) setOpen(p) }, [])
  useEffect(() => { if (open && d && d !== 'failed' && new URLSearchParams(window.location.search).get('page') === open) document.getElementById('page-' + open)?.scrollIntoView({ block: 'start' }) }, [d, open])
  const read = async (p: Page) => { setBusy(true); setErr(''); const r = await send('/api/staff/portal/handbook', 'POST', { id: p.id, v: p.v, hash: p.hash }); setBusy(false); if (!r.ok) setErr(r.error); await load() }
  return (
    <div>
      <PageTop title="Handbook" sub="How things are done here. Your manager sees which pages you have read." />
      {d === 'failed' && <Failed what="The handbook" onTry={() => { setD(null); void load() }} />}
      {!d && <Skeleton blocks={[72, 72, 72]} />}
      {err && <Note>{err}</Note>}
      {d && d !== 'failed' && <>
        {d.asks.length > 0 && <><Title right={<Link href="/staff/portal/documents" style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', color: T.deep, fontSize: fs(14.5) }}>Add it</Link>}>Your manager needs</Title><Card accent={T.amber}>{d.asks.map(a => <p key={a.id} style={{ margin: '2px 0', fontSize: fs(15.5), color: T.ink }}>{a.what}</p>)}</Card></>}
        {d.pages.length > 0 && <Title>Pages</Title>}
        {!d.pages.length && !d.asks.length && <Empty title="Nothing here yet.">When your manager writes a page, it shows here.</Empty>}
        <div style={{ display: 'grid', gap: 12 }}>{d.pages.map(p => <div key={p.id} id={'page-' + p.id}><Card accent={p.must_read && !p.read_at ? T.amber : T.sage}>
          <button type="button" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)} style={{ width: '100%', minHeight: 44, textAlign: 'start', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', color: T.ink }}><b style={{ fontSize: fs(16.5) }}>{p.title}</b><span style={{ display: 'block', fontSize: fs(14), color: p.must_read && !p.read_at ? T.amber : T.muted }}>{p.read_at ? `You read this ${dayOf(p.read_at)}` : p.changed ? 'Changed since you read it' : p.must_read ? 'Please read this' : 'Not read yet'}</span></button>
          {open === p.id && <><p style={{ margin: '10px 0 0', fontSize: fs(15.5), lineHeight: 1.55, color: T.ink, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{p.body}</p>{!p.read_at && <Btn style={{ width: '100%', marginTop: 14 }} busy={busy} onClick={() => void read(p)}>I have read this</Btn>}{!p.read_at && <p style={{ margin: '8px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>This tells your manager you have read it. It is not a signature. Ask them about anything you are not sure of.</p>}</>}
        </Card></div>)}</div>
      </>}
    </div>
  )
}
