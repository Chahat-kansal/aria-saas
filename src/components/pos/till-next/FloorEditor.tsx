'use client'
/**
 * TILL-NEXT — the owner sets the room out by hand: press a table and drag it across the floor. Everything is kept here
 * until Save, through the same /api/pos/tables calls as the layout editor in Bookings, so both show one layout.
 */
import { saveFetch } from '@/lib/api/save-fetch'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { editRoomOf, groundAt, isOutside, openFloor, pinsOf, spotsOf, touching, type FloorRow, type Spot } from './floor-scene'
import { LABEL, STARTERS } from './starter-rooms'

const ASPECT = 1130 / 723, PX = 80, STEP = 10
const FIELDS = ['name', 'seats', 'shape', 'pos_x', 'pos_y', 'width', 'height', 'rotation', 'seating_area'] as const
const SIZE: Record<string, [number, number]> = { table: [64, 64], bar: [240, 50], counter: [50, 160], kitchen: [190, 120], entrance: [60, 44], wall: [160, 14], plant: [40, 40] }
const SHAPES = [['square', 'Square'], ['round', 'Round'], ['rectangle', 'Long'], ['booth', 'Booth']]
const n = (v: unknown, d = 0) => (Number.isFinite(Number(v)) && v != null ? Number(v) : d)
const isNew = (r: FloorRow) => r.id.startsWith('new-')
const table = (r: FloorRow) => (r.element_type ?? 'table') === 'table'
const called = (r: FloorRow) => (table(r) ? `Table ${r.name}` : r.name)
/** Give rows nobody has placed a real place, so that they can be moved one at a time. */
const placed = (rows: FloorRow[]) => spotsOf(rows).map(s => ({ ...s.row, width: Math.round(s.w * PX), height: Math.round(s.d * PX), pos_x: Math.round((s.x - s.w / 2) * PX), pos_y: Math.round((s.z - s.d / 2) * PX), rotation: n(s.row.rotation), seats: n(s.row.seats), shape: s.row.shape ?? 'square' }))

export default function FloorEditor({ businessId, start, unpaid, onList, onDone }: { businessId: string; start: FloorRow[]; unpaid: (string | null)[]; onList: () => void; onDone: (changed: boolean) => void }) {
  const [rows, setRows] = useState<FloorRow[]>(() => placed(start))
  const [past, setPast] = useState<FloorRow[][]>([])
  const [id, setId] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const saved = useRef(new Map(start.map(r => [r.id, r]))), wrote = useRef(false), count = useRef(0)
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), floor = useRef<ReturnType<typeof openFloor> | null>(null)
  const drag = useRef<{ id: string; dx: number; dz: number; row: FloorRow; moved: boolean } | null>(null)

  const room = useMemo(() => editRoomOf(rows), [rows])
  const pins = useMemo(() => pinsOf(rows, ASPECT, room, true), [rows, room])
  const spots = useMemo(() => spotsOf(rows), [rows])
  const clash = useMemo(() => { const s = new Map<string, Spot>(); spots.forEach((a, i) => spots.slice(i + 1).forEach(b => { if ((table(a.row) || table(b.row)) && touching(a, b)) { s.set(a.row.id, b); s.set(b.row.id, a) } })); return s }, [spots])
  const one = rows.find(r => r.id === id) ?? null
  const changesOf = (r: FloorRow) => { const was = saved.current.get(r.id); return Object.fromEntries(FIELDS.filter(f => !was || (r[f] ?? null) !== (was[f] ?? null)).map(f => [f, r[f] ?? null])) }
  const gone = Array.from(saved.current.keys()).filter(k => !rows.some(r => r.id === k))
  const dirty = past.length > 0 && (gone.length > 0 || rows.some(r => isNew(r) || Object.keys(changesOf(r)).length > 0))

  useEffect(() => {
    // Without a graphics card the labels still move and save; only the picture is missing.
    try { floor.current = openFloor(canvas.current!, 1130, 723) } catch { floor.current = null }
    return () => { floor.current?.close(); floor.current = null }
  }, [])
  useEffect(() => { floor.current?.draw(rows, { room, chosen: id }) }, [rows, room, id])

  const change = useCallback((next: FloorRow[] | ((r: FloorRow[]) => FloorRow[])) => { setPast(p => [...p.slice(-59), rows]); setRows(next); setNote(null); setLeaving(false) }, [rows])
  const set = (patch: Partial<FloorRow>) => one && change(rows.map(r => (r.id === one.id ? { ...r, ...patch } : r)))
  const undo = () => { const last = past[past.length - 1]; if (!last) return; setRows(last); setPast(past.slice(0, -1)); if (!last.some(r => r.id === id)) setId(null) }
  const nextName = () => { let k = 1; while (rows.some(r => table(r) && r.name === String(k))) k++; return String(k) }

  const add = (kind: string, like?: FloorRow) => {
    const [w, h] = like ? [n(like.width), n(like.height)] : SIZE[kind], key = `new-${++count.current}`
    // The first clear piece of floor, so a new table never lands on another one.
    let x = 200, y = 200
    search: for (let v = 40; v < 1600; v += 40) for (let u = 40; u < room.x1 * PX - w - 20; u += 40) {
      const t = spotsOf([{ id: 'x', name: '', pos_x: u - 30, pos_y: v - 30, width: w + 60, height: h + 60 }])[0]
      if (!spots.some(s => touching(s, t))) { x = u; y = v; break search }
    }
    change([...rows, { status: 'available', seats: kind === 'table' ? 2 : 0, shape: kind === 'table' ? 'square' : 'rectangle', rotation: 0, seating_area: null, ...like, id: key, name: kind === 'table' ? nextName() : LABEL[kind], display_name: null, element_type: kind, pos_x: x, pos_y: y, width: w, height: h }]); setId(key)
  }
  const remove = () => {
    if (!one) return
    if (unpaid.includes(one.id)) { setNote(`${called(one)} has an unpaid bill. Pay it or move it first.`); return }
    change(rows.filter(r => r.id !== one.id)); setId(null)
  }
  const turn = (by: number) => one && set({ rotation: (((n(one.rotation) + by) % 360) + 360) % 360 })
  const place = (r: FloorRow, x: number, y: number) => ({ ...r, pos_x: Math.max(0, Math.round(x / STEP) * STEP), pos_y: Math.max(0, Math.round(y / STEP) * STEP) })

  const at = (e: React.PointerEvent) => { const b = box.current!.getBoundingClientRect(); return groundAt(room, ASPECT, (e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height, 0.6) }
  const down = (e: React.PointerEvent) => {
    if (saving) return
    const p = at(e), pin = (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id
    const s = spots.find(a => a.row.id === pin) ?? spots.map(a => ({ a, d: Math.hypot(a.x - p.x, a.z - p.z) })).filter(({ a, d }) => d < Math.max(a.w, a.d) / 2 + 0.2).sort((i, j) => i.d - j.d)[0]?.a
    setId(s?.row.id ?? null); if (!s) return
    drag.current = { id: s.row.id, dx: s.x - p.x, dz: s.z - p.z, row: s.row, moved: false }; box.current!.setPointerCapture(e.pointerId)
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return
    const p = at(e), s = spotsOf([d.row])[0], next = place(d.row, (p.x + d.dx - s.w / 2) * PX, (p.z + d.dz - s.d / 2) * PX)
    if (!d.moved && next.pos_x === d.row.pos_x && next.pos_y === d.row.pos_y) return
    if (!d.moved) floor.current?.draw(rows, { room, chosen: d.id })
    d.moved = true; const to = spotsOf([next])[0]; floor.current?.slide(to)
    const el = box.current!.querySelector<HTMLElement>(`[data-id="${CSS.escape(d.id)}"]`), q = pinsOf([next], ASPECT, room, true)[0]
    if (el) { el.style.left = `${q.x}%`; el.style.top = `${q.y}%` }
    d.row = { ...d.row }; (d as { to?: FloorRow }).to = next
  }
  const up = () => { const d = drag.current as (typeof drag.current & { to?: FloorRow }) | null; drag.current = null; if (d?.moved && d.to) { const to = d.to; change(rows.map(r => (r.id === d.id ? to : r))) } }

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input') || saving) return
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); return }
      const go = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]
      if (!one) return
      if (go) { e.preventDefault(); const m = place(one, n(one.pos_x) + go[0] * STEP, n(one.pos_y) + go[1] * STEP); set({ pos_x: m.pos_x, pos_y: m.pos_y }) }
      else if (e.key === 'Delete' || e.key === 'Backspace') remove()
      else if (e.key.toLowerCase() === 'r') turn(15)
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })

  const call = async (url: string, method: string, body?: unknown) => { const r = await saveFetch(url, { inline: true, method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); if (r.status === 503) throw new Error('lost'); return { ok: r.ok, status: r.status, d: await r.json().catch(() => ({})) as { table?: FloorRow; error?: string } } }
  const save = async () => {
    setSaving(true); setNote(null)
    let now = rows; const failed: string[] = []
    try {
      for (const r of rows) {
        const body = changesOf(r); if (!Object.keys(body).length) continue
        const a = isNew(r) ? await call('/api/pos/tables', 'POST', { business_id: businessId, ...body, element_type: r.element_type ?? 'table', is_guest_selectable: false }) : await call(`/api/pos/tables/${r.id}`, 'PATCH', body)
        if (!a.ok || !a.d.table) { failed.push(`${called(r)}: ${a.d.error ?? 'not saved'}`); continue }
        wrote.current = true; const row = { ...r, id: a.d.table.id }; saved.current.set(row.id, row); now = now.map(x => (x.id === r.id ? row : x))
      }
      for (const k of gone) {
        let a = await call(`/api/pos/tables/${k}`, 'DELETE')
        // Booking history keeps a table from being deleted: it is put away instead, and the bookings keep their table.
        if (a.status === 409) a = await call(`/api/pos/tables/${k}`, 'PATCH', { archived_at: new Date().toISOString() })
        const was = saved.current.get(k)!
        if (a.ok) { wrote.current = true; saved.current.delete(k) } else { failed.push(`${called(was)}: ${a.d.error ?? 'not removed'}`); now = [...now, ...placed([was, was]).slice(0, 1)] }
      }
    } catch { failed.push('The connection dropped. What is left has not been saved. Try again.') }
    setSaving(false)
    if (!failed.length) { onDone(true); return }
    setRows(now); setId(null); setNote(failed.join(' '))
  }

  const pair = id ? clash.get(id) : undefined, warn = pair && one ? `${called(one)} is touching ${table(pair.row) ? 'table ' + pair.row.name : 'the ' + pair.row.name.toLowerCase()}.` : clash.size ? 'Some tables are touching. They are marked in red.' : null
  const step = (label: string, value: string, less: () => void, more: () => void) => <div className="tn-step"><span>{label}</span><button aria-label={`${label}: less`} onClick={less}>−</button><b>{value}</b><button aria-label={`${label}: more`} onClick={more}>+</button></div>
  const metres = (v: unknown) => `${(n(v) / PX).toFixed(1)} m`
  const seats = rows.filter(table).reduce((a, r) => a + n(r.seats), 0)

  return (
    <div className="tn-floor tn-edit" role="dialog" aria-modal="true" aria-label="Change the room">
      <header>
        <h2>Your room</h2>
        <button className="tn-btn" onClick={onList}>Edit as a list</button>
        <button className="tn-btn" disabled={!past.length || saving} onClick={undo}>Undo</button>
        <button className="tn-btn" disabled={saving} onClick={() => (dirty && !leaving ? setLeaving(true) : onDone(wrote.current))}>{leaving ? 'Lose the changes?' : 'Cancel'}</button>
        <button className="tn-btn tn-go" disabled={!dirty || saving} onClick={() => void save()}>{saving ? 'Saving' : 'Save'}</button>
      </header>
      {(note ?? warn) && <p role="alert">{note ?? warn}</p>}
      <div className="tn-bench">
        <div ref={box} className="tn-room" style={{ aspectRatio: String(ASPECT) }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setRows(r => [...r]) }}>
          <canvas ref={canvas} aria-hidden="true" />
          {pins.map(({ row, x, y }) => <button key={row.id} data-id={row.id} className="tn-pin" data-kind={table(row) ? 'table' : 'thing'} data-state={clash.has(row.id) ? 'clash' : row.id === id ? 'chosen' : 'free'} aria-pressed={row.id === id} aria-label={`${called(row)}. Arrow keys move it, R turns it.`} onFocus={() => { if (!drag.current) setId(row.id) }} style={{ left: `${x}%`, top: `${y}%` }}>{row.name}</button>)}
          {rows.length === 0 && (
            <div className="tn-starters"><h3>Start from the room closest to yours</h3>
              {STARTERS.map(s => <button key={s.name} onPointerDown={e => e.stopPropagation()} onClick={() => change(s.rows)}><b>{s.name}</b><small>{s.about}</small></button>)}
            </div>
          )}
        </div>
        <aside>
          {one ? (<>
            <label>Name<input value={one.name} maxLength={24} onChange={e => set({ name: e.target.value })} onBlur={() => { if (!one.name.trim()) set({ name: table(one) ? nextName() : LABEL[one.element_type ?? 'table'] }) }} /></label>
            {table(one) && <>
              {step('Seats', String(n(one.seats)), () => set({ seats: Math.max(1, n(one.seats) - 1) }), () => set({ seats: Math.min(30, n(one.seats) + 1) }))}
              <div className="tn-pick" role="group" aria-label="Shape">{SHAPES.map(([v, l]) => <button key={v} aria-pressed={one.shape === v} onClick={() => set({ shape: v, ...(v === 'rectangle' && n(one.width) === n(one.height) ? { width: 110, height: 64 } : v === 'booth' && n(one.width) < 130 ? { width: 170, height: 90 } : (v === 'square' || v === 'round') && n(one.width) !== n(one.height) ? { width: 72, height: 72 } : {}) })}>{l}</button>)}</div>
            </>}
            {step('Width', metres(one.width), () => set({ width: Math.max(10, n(one.width) - 10) }), () => set({ width: Math.min(1600, n(one.width) + 10) }))}
            {step('Depth', metres(one.height), () => set({ height: Math.max(10, n(one.height) - 10) }), () => set({ height: Math.min(1600, n(one.height) + 10) }))}
            {step('Turn', `${n(one.rotation)}°`, () => turn(-15), () => turn(15))}
            {table(one) && <div className="tn-pick" role="group" aria-label="Where it is"><button aria-pressed={!isOutside(one)} onClick={() => isOutside(one) && set({ seating_area: saved.current.get(one.id)?.seating_area && !isOutside(saved.current.get(one.id)!) ? saved.current.get(one.id)!.seating_area : null })}>Inside</button><button aria-pressed={isOutside(one)} onClick={() => !isOutside(one) && set({ seating_area: 'Outside' })}>Outside</button></div>}
            <div className="tn-two"><button className="tn-btn" onClick={() => add(one.element_type ?? 'table', one)}>Copy</button><button className="tn-btn" onClick={remove}>Remove</button></div>
            <button className="tn-btn tn-go" onClick={() => add('table')}>Add a table</button>
          </>) : (<>
            <h3>Add to the room</h3>
            {Object.entries(LABEL).map(([k, l]) => <button key={k} className={k === 'table' ? 'tn-btn tn-go' : 'tn-btn'} onClick={() => add(k)}>{l}</button>)}
            <small>Drag anything to move it. Press it to change its size, seats or shape.</small>
          </>)}
        </aside>
      </div>
      <footer>{rows.filter(table).length} tables, {seats} seats{dirty ? '. Not saved yet.' : ''}</footer>
    </div>
  )
}
