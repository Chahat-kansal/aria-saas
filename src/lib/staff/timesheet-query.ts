/**
 * TEAM-2 — the owner asks a person about one of their timesheets, and the person answers from their phone.
 *
 * Both are kept on the timesheet itself (entries in `allowances`), so the question, the answer and the hours they are
 * about are one record. A question holds the timesheet back from "approve the clean ones" until the owner has read the
 * answer. Nothing is texted or emailed: the person gets a notice in the app. Server only for the writes.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'

type Entry = Record<string, unknown>
const list = (raw: unknown): Entry[] => (Array.isArray(raw) ? raw.filter((e): e is Entry => !!e && typeof e === 'object') : [])
export interface Asked { text: string; at: string; answer: { text: string; at: string } | null }

/** Every question on a timesheet, oldest first, each with the first answer given after it. */
export function questionsOn(allowances: unknown): Asked[] {
  const all = list(allowances), answers = all.filter(e => e.type === 'query_answer' && e.text && e.at)
  return all.filter(e => e.type === 'query' && e.text && e.at).map(q => {
    const a = answers.find(x => String(x.about ?? '') === String(q.at)) ?? null
    return { text: String(q.text), at: String(q.at), answer: a ? { text: String(a.text), at: String(a.at) } : null }
  })
}
/** The line the owner reads on that timesheet. */
export function questionWords(allowances: unknown): string | null {
  const q = questionsOn(allowances)
  if (!q.length) return null
  return q.map(x => (x.answer ? `You asked: “${x.text}” They answered: “${x.answer.text}”` : `You asked: “${x.text}” No answer yet.`)).join(' ')
}

const clean = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n)
async function append(businessId: string, sheetId: string, staffId: string | null, make: (all: Entry[], row: { approved: boolean | null }) => Entry | string): Promise<string | null> {
  // Twice at most: the clock may write to the same timesheet between our read and our save, and its write must not be lost.
  for (let i = 0; i < 2; i++) {
    let q = supabaseAdmin.from('pos_timesheets').select('id,allowances,approved,updated_at').eq('id', sheetId).eq('business_id', businessId)
    if (staffId) q = q.eq('staff_member_id', staffId)
    const { data, error } = await q.maybeSingle()
    if (error) return error.message
    if (!data) return 'That timesheet was not found.'
    const row = data as { allowances: unknown; approved: boolean | null; updated_at: string }, all = list(row.allowances), add = make(all, row)
    if (typeof add === 'string') return add
    const { data: saved, error: e } = await supabaseAdmin.from('pos_timesheets').update({ allowances: [...all, add], updated_at: new Date().toISOString() }).eq('id', sheetId).eq('business_id', businessId).eq('updated_at', row.updated_at).select('id')
    if (e) return e.message
    if ((saved ?? []).length) return null
  }
  return 'That timesheet changed while this was being saved. Please try again.'
}

/** Owner only (the route checks). An approved timesheet is settled: change it first if it is wrong. */
export function askAbout(businessId: string, sheetId: string, text: string, ownerUserId: string, now = new Date()): Promise<string | null> {
  const words = clean(text, 300)
  if (words.length < 3) return Promise.resolve('Write the question first.')
  return append(businessId, sheetId, null, (all, row) => {
    if (row.approved === true) return 'That timesheet is already approved.'
    if (questionsOn(all).some(q => !q.answer)) return 'You have already asked about this one. Wait for the answer, or talk to them.'
    return { type: 'query', text: words, at: now.toISOString(), by: ownerUserId }
  })
}
/** The person's own timesheet only. Answers the oldest question still open. */
export function answerQuestion(businessId: string, staffId: string, sheetId: string, text: string, now = new Date()): Promise<string | null> {
  const words = clean(text, 500)
  if (words.length < 1) return Promise.resolve('Write your answer first.')
  return append(businessId, sheetId, staffId, all => {
    const open = questionsOn(all).find(q => !q.answer)
    return open ? { type: 'query_answer', text: words, at: now.toISOString(), about: open.at } : 'There is no open question on that timesheet.'
  })
}
