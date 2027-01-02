/** BEAT-THEM-1 — the small record behind table moves, kept in agent_settings ('table_moves'). Booking ids only: no names, no numbers. Server only. */
import { waitUntil } from '@vercel/functions'
import { businessToday } from '@/lib/date-au'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { normaliseMoves, tidyMoves, type MovesDoc, type Placed } from './make-room-rules'

export const loadMoves = async (bid: string): Promise<MovesDoc> => normaliseMoves((await loadDoc(bid, 'table_moves')).config)
export const changeMoves = <R,>(bid: string, fn: (d: MovesDoc) => { doc: MovesDoc; result?: R }) => mutateDoc<MovesDoc, R>(bid, 'table_moves', normaliseMoves, fn)
/** A day's grace, because this does not know the venue's own clock. */
const keepFrom = () => businessToday('Pacific/Honolulu')
export function rememberPlaced(bid: string, p: Placed): void {
  waitUntil(changeMoves(bid, d => { const t = tidyMoves(d, keepFrom()); return { doc: { ...t, placed: [...t.placed.filter(x => x.id !== p.id), p] } } })
    .then(() => undefined, (e: Error) => console.error('[table-moves] not remembered, so this booking will not be moved:', p.id, e.message)))
}
