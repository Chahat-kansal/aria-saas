import { supabaseAdmin } from '@/lib/supabase-admin'
import { insightKey } from './insight-copies'

export type AnswerResult = { ok: true; title: string } | { ok: false; error: string; status: number }

/**
 * Record the owner's answer to one insight and close its waiting copies. `businessId` is the caller's own,
 * already verified; every read and write is held to it. The tapped row carries the answer (the outcome learner
 * reads 'approved' rows); copies are marked 'expired' so one yes is not counted twenty times.
 */
export async function answerInsight(businessId: string, id: string, answer: 'approved' | 'ignored'): Promise<AnswerResult> {
  const { data: row, error } = await supabaseAdmin.from('aria_actions').select('id, title, source, status').eq('id', id).eq('business_id', businessId).maybeSingle()
  if (error) return { ok: false, error: error.message, status: 500 }
  if (!row) return { ok: false, error: 'That idea was not found.', status: 404 }
  const now = new Date().toISOString()
  const { data: done, error: upErr } = await supabaseAdmin.from('aria_actions').update({ status: answer, updated_at: now }).eq('id', id).eq('business_id', businessId).select('id')
  if (upErr) return { ok: false, error: upErr.message, status: 500 }
  if (!done?.length) return { ok: false, error: 'Your answer was not saved. Try again.', status: 500 }

  const { data: others, error: othersErr } = await supabaseAdmin.from('aria_actions').select('id, title, source').eq('business_id', businessId).eq('status', 'pending').limit(500)
  if (othersErr) { console.error('[answer-insight] copies read failed:', othersErr.message); return { ok: true, title: String(row.title ?? '') } }
  const copies = (others ?? []).filter(o => o.id !== id && insightKey(o) === insightKey(row)).map(o => o.id as string)
  if (copies.length) {
    const { error: copyErr } = await supabaseAdmin.from('aria_actions').update({ status: 'expired', updated_at: now }).eq('business_id', businessId).eq('status', 'pending').in('id', copies)
    if (copyErr) console.error('[answer-insight] copies not closed:', copyErr.message)
  }
  return { ok: true, title: String(row.title ?? '') }
}
