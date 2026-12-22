import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { businessToday } from '@/lib/date-au'
import type { GiftCardResult } from '@/lib/pos/gift-card'
import { isCreditNoteCode } from '@/lib/pos/tenders'

/**
 * POS-1 — credit notes (SC-…), given for a return. They could be made but not spent: no screen on the till
 * took one. Same rules as a gift card: history first, once per sale, and the balance moves only if it still
 * holds what was read.
 */
interface Note { id: string; code: string; balance: number | string; is_active: boolean | null; expires_at: string | null }
const COLS = 'id, code, balance, is_active, expires_at'
const cents = (n: unknown) => Math.round((Number(n) || 0) * 100)
const rowId = (what: string) => {
  const h = createHash('sha256').update(what).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

export async function findCreditNote(db: SupabaseClient, businessId: string, code: string): Promise<{ note: Note | null; error: string | null }> {
  const { data, error } = await db.from('pos_store_credits').select(COLS).eq('business_id', businessId).eq('code', String(code).toUpperCase().trim()).maybeSingle()
  return { note: (data as Note | null) ?? null, error: error?.message ?? null }
}

export function creditNoteProblem(note: Note | null, amount = 0, today = businessToday()): string | null {
  if (!note || !isCreditNoteCode(note.code)) return 'Credit note not found'
  if (cents(note.balance) <= 0) return 'Credit note has already been used'
  if (note.is_active === false) return 'Credit note has been cancelled'
  if (note.expires_at && String(note.expires_at).slice(0, 10) < today) return 'Credit note has expired'
  return cents(note.balance) < cents(amount) ? `Credit note has only A$${(cents(note.balance) / 100).toFixed(2)} left; this needs A$${amount.toFixed(2)}.` : null
}

/** `amount` above 0 spends it on the sale `forId`; below 0 gives it back (a refund or void, `forId`). */
export async function moveCreditNote(db: SupabaseClient, p: { businessId: string; code: string; forId: string; amount: number; note: string }): Promise<GiftCardResult> {
  const spend = p.amount > 0, amount = Math.abs(cents(p.amount)) / 100
  if (amount === 0) return { ok: true, already: false, balance: 0 }
  for (let i = 0; i < 5; i++) {
    const { note, error } = await findCreditNote(db, p.businessId, p.code)
    if (error) return { ok: false, status: 500, error }
    if (!note) return { ok: false, status: 402, error: 'Credit note not found' }
    const id = rowId((spend ? 'note-spend:' : 'note-back:') + note.id + ':' + p.forId)
    const { data: done, error: doneErr } = await db.from('pos_store_credit_txns').select('id').eq('id', id).maybeSingle()
    if (doneErr) return { ok: false, status: 500, error: doneErr.message }
    if (done) return { ok: true, already: true, balance: Number(note.balance) || 0 }
    const no = spend ? creditNoteProblem(note, amount) : null
    if (no) return { ok: false, status: 402, error: no }
    const to = (cents(note.balance) + (spend ? -1 : 1) * cents(amount)) / 100
    const { error: rowErr } = await db.from('pos_store_credit_txns').insert({
      id, business_id: p.businessId, credit_id: note.id, sale_id: p.forId, amount: spend ? -amount : amount,
      type: spend ? 'redeem' : 'adjust', balance_after: to, note: p.note,
    })
    if (rowErr?.code === '23505') return { ok: false, status: 409, error: 'This sale is still being saved.' }
    if (rowErr) return { ok: false, status: 500, error: rowErr.message }
    const { data: moved, error: moveErr } = await db.from('pos_store_credits')
      .update({ balance: to, is_active: to > 0, redeemed_at: to === 0 ? new Date().toISOString() : null })
      .eq('id', note.id).eq('balance', note.balance).select('id')
    if (!moveErr && moved?.length) return { ok: true, already: false, balance: to }
    const { error: undoErr } = await db.from('pos_store_credit_txns').delete().eq('id', id)
    if (moveErr || undoErr) return { ok: false, status: 500, error: (moveErr ?? undoErr)!.message }
  }
  return { ok: false, status: 409, error: 'The credit note is being used on another till. Trying again.' }
}
