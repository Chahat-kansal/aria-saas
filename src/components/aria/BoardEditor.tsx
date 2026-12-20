'use client'
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * PARITY-7 P3 (C7) — the plan board editor: columns of sticky notes, light arrows between notes.
 * Saves automatically (rev-checked: a save made on another phone first is never overwritten — this one
 * is told and offered the newer board). "Ask Aria to change it" drafts a new version from this board.
 * Phone first: columns scroll sideways one at a time; every control is at least 44px.
 */
type Note = { id: string; col: string; text: string; color: 'yellow' | 'green' | 'pink' | 'blue' | 'grey'; done?: boolean }
type Col = { id: string; title: string }
type Arrow = { from: string; to: string; label?: string }
type Board = { version: 1; title: string; columns: Col[]; notes: Note[]; arrows: Arrow[] }

const COLORS: Note['color'][] = ['yellow', 'green', 'pink', 'blue', 'grey']
const HEX: Record<Note['color'], string> = { yellow: '#FFF3B0', green: '#DDEFD9', pink: '#F9DDE6', blue: '#DCE8F7', grey: '#ECECEC' }
const C = { ink: '#101828', muted: '#475467', forest: '#2D5240', border: 'rgba(16,24,40,0.12)', surface: '#F1F4EF', warn: '#8A4B08' }
const btn: React.CSSProperties = { minHeight: 44, minWidth: 44, borderRadius: 10, border: '1px solid ' + C.border, background: '#fff', color: C.ink, fontSize: 13, padding: '0 10px' }

function uid(p: string) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) }

export function BoardEditor({ id }: { id: string }) {
  const [board, setBoard] = useState<Board | null>(null)
  const [rev, setRev] = useState(0)
  const [status, setStatus] = useState<string>('')
  const [conflict, setConflict] = useState<{ board: Board; rev: number } | null>(null)
  const [linkFrom, setLinkFrom] = useState<string | null>(null)
  const [ask, setAsk] = useState('')
  const [busy, setBusy] = useState(false)
  const [headStatus, setHeadStatus] = useState<{ status: string; note: string | null }>({ status: '', note: null })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const revRef = useRef(0)

  const load = useCallback(async () => {
    const r = await fetch('/api/aria/boards/' + encodeURIComponent(id), { cache: 'no-store' })
    const j = await r.json().catch(() => ({})) as { board?: Board | null; rev?: number; status?: string; status_note?: string | null; error?: string }
    if (!r.ok) { setStatus(j.error ?? 'Could not open this board.'); return null }
    setHeadStatus({ status: j.status ?? '', note: j.status_note ?? null })
    if (j.board) { setBoard(j.board); setRev(j.rev ?? 0); revRef.current = j.rev ?? 0 }
    return j
  }, [id])

  useEffect(() => {
    let alive = true, tries = 0
    const tick = async () => { const j = await load(); tries++; if (alive && j && j.status === 'generating' && tries < 60) setTimeout(tick, 3000) }
    void tick()
    return () => { alive = false }
  }, [load])

  const save = useCallback(async (b: Board) => {
    setStatus('Saving…')
    const r = await fetch('/api/aria/boards/' + encodeURIComponent(id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ board: b, rev: revRef.current }) })
    const j = await r.json().catch(() => ({})) as { rev?: number; board?: Board; error?: string }
    if (r.status === 409 && j.board) { setConflict({ board: j.board, rev: j.rev ?? 0 }); setStatus('This board was changed on another device.'); return }
    if (!r.ok) { setStatus(j.error ?? 'Not saved.'); return }
    revRef.current = j.rev ?? revRef.current + 1; setRev(revRef.current); setStatus('Saved')
  }, [id])

  function change(next: Board) {
    setBoard(next)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { void save(next) }, 700)
  }
  const upd = (fn: (b: Board) => Board) => board && change(fn(structuredClone(board)))

  async function askAria() {
    if (ask.trim().length < 2) return
    setBusy(true); setStatus('Aria is redrafting the board…')
    try {
      const r = await fetch('/api/aria/artifacts/' + encodeURIComponent(id) + '/edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instruction: ask.trim() }) })
      const j = await r.json().catch(() => ({})) as { status?: string; status_note?: string | null; error?: string }
      if (!r.ok) setStatus(j.error ?? 'That did not go through.')
      else { setStatus(j.status === 'failed' ? 'Aria could not change it: ' + (j.status_note ?? '') + ' Your board is unchanged.' : 'Aria saved a new version.'); setAsk(''); await load() }
    } finally { setBusy(false) }
  }

  if (!board) return <div style={{ padding: 16, color: C.muted }}>{headStatus.status === 'generating' ? 'Aria is drafting your board…' : status || 'Opening…'}</div>
  const byId = new Map(board.notes.map(n => [n.id, n]))
  return (
    <div>
      <input aria-label="Board name" value={board.title} onChange={e => upd(b => ({ ...b, title: e.target.value.slice(0, 120) }))}
        style={{ fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontSize: 26, color: C.forest, border: 'none', background: 'transparent', width: '100%', minHeight: 44 }} />
      <div style={{ fontSize: 12, color: C.muted, minHeight: 20 }} role="status">{status}{headStatus.note ? ' · ' + headStatus.note : ''}{linkFrom ? ' · Tap the note this one leads to' : ''}</div>
      {conflict && (
        <div style={{ background: '#FFF4E5', padding: 10, borderRadius: 10, margin: '8px 0', fontSize: 13 }}>
          Someone saved this board on another device.{' '}
          <button type="button" style={btn} onClick={() => { setBoard(conflict.board); setRev(conflict.rev); revRef.current = conflict.rev; setConflict(null); setStatus('Showing the newer board') }}>Show theirs</button>{' '}
          <button type="button" style={btn} onClick={() => { revRef.current = conflict.rev; setRev(conflict.rev); setConflict(null); void save(board) }}>Keep mine</button>
        </div>
      )}
      <div style={{ display: 'flex', gap: 12, overflowX: 'auto', scrollSnapType: 'x mandatory', paddingBottom: 8 }}>
        {board.columns.map((c, ci) => (
          <section key={c.id} style={{ flex: '0 0 min(82vw, 300px)', scrollSnapAlign: 'start', background: C.surface, borderRadius: 14, padding: 10 }}>
            <input aria-label="Column name" value={c.title} onChange={e => upd(b => { b.columns[ci]!.title = e.target.value.slice(0, 60); return b })}
              style={{ width: '100%', minHeight: 44, border: 'none', background: 'transparent', fontWeight: 700, fontSize: 13, letterSpacing: '.06em', textTransform: 'uppercase', color: C.muted }} />
            {board.notes.filter(n => n.col === c.id).map(n => {
              const outs = board.arrows.filter(a => a.from === n.id)
              return (
                <div key={n.id} style={{ background: HEX[n.color], borderRadius: 10, padding: 8, marginBottom: 8, boxShadow: '0 1px 2px rgba(0,0,0,.08)', outline: linkFrom === n.id ? '2px solid ' + C.forest : undefined }}
                  onClick={() => { if (linkFrom && linkFrom !== n.id) { const from = linkFrom; setLinkFrom(null); upd(b => (b.arrows.some(a => a.from === from && a.to === n.id) ? b : { ...b, arrows: [...b.arrows, { from, to: n.id }] })) } }}>
                  <textarea aria-label="Note" value={n.text} rows={Math.min(6, Math.max(2, Math.ceil(n.text.length / 32)))}
                    onChange={e => upd(b => { const x = b.notes.find(y => y.id === n.id)!; x.text = e.target.value.slice(0, 400); return b })}
                    style={{ width: '100%', border: 'none', background: 'transparent', resize: 'none', fontSize: 14, color: C.ink, textDecoration: n.done ? 'line-through' : undefined, opacity: n.done ? 0.6 : 1 }} />
                  {outs.length > 0 && <div style={{ fontSize: 11, color: C.muted }}>{outs.map(a => '→ ' + (byId.get(a.to)?.text.slice(0, 30) ?? '')).join(' · ')}</div>}
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                    <button type="button" style={btn} aria-label="Move left" disabled={ci === 0} onClick={() => upd(b => { b.notes.find(y => y.id === n.id)!.col = b.columns[ci - 1]!.id; return b })}>◀</button>
                    <button type="button" style={btn} aria-label="Move right" disabled={ci === board.columns.length - 1} onClick={() => upd(b => { b.notes.find(y => y.id === n.id)!.col = b.columns[ci + 1]!.id; return b })}>▶</button>
                    <button type="button" style={btn} aria-label="Change colour" onClick={() => upd(b => { const x = b.notes.find(y => y.id === n.id)!; x.color = COLORS[(COLORS.indexOf(x.color) + 1) % COLORS.length]!; return b })}>●</button>
                    <button type="button" style={btn} aria-pressed={!!n.done} onClick={() => upd(b => { const x = b.notes.find(y => y.id === n.id)!; x.done = !x.done || undefined; return b })}>{n.done ? 'Undo' : 'Done'}</button>
                    <button type="button" style={btn} onClick={e => { e.stopPropagation(); setLinkFrom(linkFrom === n.id ? null : n.id) }}>{linkFrom === n.id ? 'Cancel link' : 'Link →'}</button>
                    <button type="button" style={{ ...btn, color: C.warn }} aria-label="Remove note" onClick={() => upd(b => ({ ...b, notes: b.notes.filter(y => y.id !== n.id), arrows: b.arrows.filter(a => a.from !== n.id && a.to !== n.id) }))}>✕</button>
                  </div>
                </div>
              )
            })}
            <button type="button" style={{ ...btn, width: '100%', borderStyle: 'dashed' }} onClick={() => upd(b => ({ ...b, notes: [...b.notes, { id: uid('n'), col: c.id, text: '', color: 'yellow' }] }))}>+ Add a note</button>
          </section>
        ))}
        {board.columns.length < 12 && <button type="button" style={{ ...btn, flex: '0 0 140px', borderStyle: 'dashed' }} onClick={() => upd(b => ({ ...b, columns: [...b.columns, { id: uid('c'), title: 'New column' }] }))}>+ Column</button>}
      </div>
      {board.arrows.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '.06em' }}>Links</div>
          {board.arrows.map((a, i) => (
            <div key={a.from + a.to} className="flex items-center gap-2" style={{ fontSize: 13, minHeight: 44 }}>
              <span>{byId.get(a.from)?.text.slice(0, 40)} → {byId.get(a.to)?.text.slice(0, 40)}</span>
              <button type="button" style={btn} aria-label="Remove link" onClick={() => upd(b => ({ ...b, arrows: b.arrows.filter((_, j) => j !== i) }))}>✕</button>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={e => { e.preventDefault(); void askAria() }} className="flex gap-2" style={{ marginTop: 14 }}>
        <input value={ask} onChange={e => setAsk(e.target.value)} placeholder="Ask Aria to change it… e.g. “add a column for the week after”" aria-label="Ask Aria to change the board"
          style={{ flex: 1, minHeight: 44, borderRadius: 10, border: '1px solid ' + C.border, padding: '0 12px', fontSize: 14 }} disabled={busy} />
        <button type="submit" disabled={busy || ask.trim().length < 2} style={{ ...btn, background: C.forest, color: '#fff', border: 'none' }}>{busy ? 'Working…' : 'Ask Aria'}</button>
      </form>
      <p style={{ fontSize: 11, color: C.muted, marginTop: 8 }}>Saved automatically (version {rev}). Aria&apos;s drafts are kept as versions; your edits are yours. Notes are plans, not actions — nothing here sends, orders or changes anything.</p>
    </div>
  )
}
