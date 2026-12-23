'use client'
/** TILL-NEXT — "Which table?": the owner's own room in 3D, with a button on every table. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isBusy } from '@/components/venue/venue-rules'
import { drawFloor, pinsOf, type FloorRow } from './floor-scene'

const ASPECT = 1130 / 723
const toClean = (s?: string | null) => s === 'cleaning' || s === 'dirty'

export default function FloorPicker({ businessId, chosen, onPick, onEdit, onClose }: {
  businessId: string; chosen: string | null; onPick: (t: { id: string; name: string; status: string }) => void; onEdit: () => void; onClose: () => void
}) {
  const [rows, setRows] = useState<FloorRow[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/pos/tables?business_id=${businessId}`), d = await r.json()
      setRows(d.tables ?? []); setProblem(d.tables ? null : 'Your tables could not be loaded.')
    } catch { setRows([]); setProblem('Your tables could not be loaded. Check the connection and try again.') }
  }, [businessId])
  useEffect(() => { void load() }, [load])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])

  const pins = useMemo(() => pinsOf(rows ?? [], ASPECT), [rows])
  useEffect(() => {
    if (!canvas.current || !rows?.length) return
    // No WebGL on this device: the buttons still stand where the tables are, only the picture is missing.
    try { return drawFloor(canvas.current, rows, 1130, 723) } catch { return }
  }, [rows])

  const clean = async (id: string) => {
    const r = await fetch(`/api/pos/tables/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'available' }) }).catch(() => null)
    if (!r?.ok) { setProblem('That table could not be marked clean. Try again.'); return }
    void load()
  }

  return (
    <div className="tn-floor" role="dialog" aria-modal="true" aria-label="Which table?">
      <header><h2>Which table?</h2><button className="tn-btn" onClick={onEdit}>Edit tables</button><button className="tn-btn" onClick={onClose}>Cancel</button></header>
      {problem && <p role="alert">{problem}</p>}
      {rows && rows.length === 0 && !problem && <p>No tables yet. Press Edit tables to add your first one.</p>}
      {rows && rows.length > 0 && (
        <div className="tn-room" style={{ aspectRatio: String(ASPECT) }}>
          <canvas key={rows.map(r => r.id + r.status).join()} ref={canvas} aria-hidden="true" />
          {pins.map(({ row, x, y }) => {
            const busy = isBusy(row.status ?? null), dirty = toClean(row.status), name = row.display_name || row.name
            return (
              <button key={row.id} className="tn-pin" data-state={row.id === chosen ? 'chosen' : dirty ? 'clean' : busy ? 'busy' : 'free'} style={{ left: `${x}%`, top: `${y}%` }}
                aria-label={`${name}, ${row.seats ?? 0} seats, ${dirty ? 'needs cleaning, press when clean' : busy ? 'taken' : row.status === 'reserved' ? 'reserved' : 'free'}`}
                onClick={() => (dirty ? void clean(row.id) : onPick({ id: row.id, name: row.name, status: row.status ?? 'available' }))}>
                {row.name}{dirty && <small>clean?</small>}{row.status === 'reserved' && <small>booked</small>}
              </button>
            )
          })}
        </div>
      )}
      <footer><i data-state="free" />Free<i data-state="busy" />Taken<i data-state="chosen" />This sale</footer>
    </div>
  )
}
