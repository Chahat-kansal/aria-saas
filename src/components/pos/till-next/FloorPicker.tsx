'use client'
/** TILL-NEXT — "Which table?": the owner's own room in 3D, with a button on every table. */
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isBusy } from '@/components/venue/venue-rules'
import FloorEditor from './FloorEditor'
import { drawFloor, pinsOf, type FloorRow } from './floor-scene'

const ASPECT = 1130 / 723
const toClean = (s?: string | null) => s === 'cleaning' || s === 'dirty'

export default function FloorPicker({ businessId, chosen, bills = [], onPick, onEdit, onClose }: {
  businessId: string; bills?: { table_id: string | null; total: number; opened_at: string; /** How many tables share this bill. */ tables?: number }[]; chosen: string | null; onPick: (t: { id: string; name: string; status: string }) => void; onEdit: () => void; onClose: () => void
}) {
  const [rows, setRows] = useState<FloorRow[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)

  const read = useReader()
  const load = useCallback(async () => {
    try {
      const d = await read<{ tables?: FloorRow[] }>(`/api/pos/tables?business_id=${businessId}`, { what: 'your tables', quiet: true, fresh: true }) // who sits where changes by the minute
      setRows(d.tables ?? []); setProblem(d.tables ? null : 'Your tables could not be loaded.')
    } catch { setRows([]); setProblem('Your tables could not be loaded. Check the connection and try again.') }
  }, [businessId, read])
  useEffect(() => { void load() }, [load])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !editing) onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose, editing])

  const pins = useMemo(() => pinsOf(rows ?? [], ASPECT), [rows])
  useEffect(() => {
    if (!canvas.current || !rows?.length) return
    // No WebGL on this device: the buttons still stand where the tables are, only the picture is missing.
    try { return drawFloor(canvas.current, rows, 1130, 723) } catch { return }
  }, [rows, editing])

  const clean = async (id: string) => {
    const r = await saveFetch(`/api/pos/tables/${id}`, { inline: true, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'available' }) }).catch(() => null)
    if (!r?.ok) { setProblem('That table could not be marked clean. Try again.'); return }
    void load()
  }

  if (editing && rows) return <FloorEditor businessId={businessId} start={rows} unpaid={bills.map(b => b.table_id)} onList={onEdit} onDone={changed => { setEditing(false); if (changed) void load() }} />
  return (
    <div className="tn-floor" role="dialog" aria-modal="true" aria-label="Which table?">
      <header><h2>Which table?</h2>{!!rows?.length && !problem && <button className="tn-btn" onClick={() => setEditing(true)}>Change the room</button>}<button className="tn-btn" onClick={onClose}>Cancel</button></header>
      {problem && <p role="alert">{problem}</p>}
      {rows && rows.length === 0 && !problem && <p>No tables yet. <button className="tn-btn" onClick={() => setEditing(true)}>Set up your room</button></p>}
      {rows && rows.length > 0 && (
        <div className="tn-room" style={{ aspectRatio: String(ASPECT) }}>
          <canvas key={rows.map(r => r.id + r.status).join()} ref={canvas} aria-hidden="true" />
          {pins.map(({ row, x, y }) => {
            const bill = bills.find(b => b.table_id === row.id), mins = bill ? Math.max(0, Math.round((Date.now() - Date.parse(bill.opened_at)) / 60000)) : 0
            const busy = !!bill || isBusy(row.status ?? null), dirty = toClean(row.status), name = row.display_name || row.name
            return (
              <button key={row.id} className="tn-pin" data-state={row.id === chosen ? 'chosen' : dirty ? 'clean' : busy ? 'busy' : 'free'} style={{ left: `${x}%`, top: `${y}%` }}
                aria-label={`${name}, ${row.seats ?? 0} seats, ${dirty ? 'needs cleaning, press when clean' : busy ? 'taken' : row.status === 'reserved' ? 'reserved' : 'free'}`}
                onClick={() => (dirty ? void clean(row.id) : onPick({ id: row.id, name: row.name, status: row.status ?? 'available' }))}>
                {row.name}{bill && <small>${bill.total.toFixed(2)}{(bill.tables ?? 1) > 1 && <><br />{bill.tables} tables</>}<br />{mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60}`}</small>}{dirty && <small>clean?</small>}{row.status === 'reserved' && <small>booked</small>}
              </button>
            )
          })}
        </div>
      )}
      {/* On a phone the picture is small, so every table is also a full-size button below it. */}
      {rows && <div className="tn-tables">{[...pins].sort((a, b) => a.row.name.localeCompare(b.row.name, undefined, { numeric: true })).map(({ row }) => {
        const bill = bills.find(b => b.table_id === row.id), dirty = toClean(row.status), busy = !!bill || isBusy(row.status ?? null)
        return <button key={row.id} data-state={row.id === chosen ? 'chosen' : dirty ? 'clean' : busy ? 'busy' : 'free'} onClick={() => (dirty ? void clean(row.id) : onPick({ id: row.id, name: row.name, status: row.status ?? 'available' }))}><b>{row.name}</b><small>{bill ? `$${bill.total.toFixed(2)}` : dirty ? 'clean?' : row.status === 'reserved' ? 'booked' : `${row.seats ?? 0} seats`}</small></button>
      })}</div>}
      <footer><i data-state="free" />Free<i data-state="busy" />Taken<i data-state="chosen" />This sale</footer>
    </div>
  )
}
