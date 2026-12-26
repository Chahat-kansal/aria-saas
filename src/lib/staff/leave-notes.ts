/**
 * TEAM-8 — what is said about a leave request after it was sent: why it was declined, and that the person has asked to cancel leave already
 * approved. staff_leave has one free-text column, so each is a line of its own in plain words that anyone reading the row can understand,
 * after whatever was typed ("Part day 12:00 to 15:00" stays at the front: time-off.ts reads it there). Pure and client-safe.
 */
import { noteOnly } from './time-off'

const WHY = 'Declined because: ', ASK = /^Asked to cancel on (\d{4}-\d{2}-\d{2})(?:: (.*))?$/, KEPT = /^Not cancelled on (\d{4}-\d{2}-\d{2})\.?$/
const lines = (n: string | null | undefined) => (n ?? '').split('\n')
const clean = (t: string, max: number) => t.replace(/\s+/g, ' ').trim().slice(0, max)
const isOurs = (l: string) => l.startsWith(WHY) || ASK.test(l) || KEPT.test(l)
/** What the person typed, with none of Aria's lines. Typed text can never pass for one of them: it is folded onto one line, and quoted if it starts like one. */
export const typedNote = (t: string | null | undefined, max = 300) => { const c = clean(t ?? '', max); return c ? (isOurs(c) ? `“${c}”` : c) : null }
export interface LeaveNotes { note: string | null; declined_because: string | null; /** Waiting for an answer to "please cancel this". */ cancel_asked: { on: string; why: string | null } | null }
export function readLeaveNotes(notes: string | null | undefined): LeaveNotes {
  const all = lines(notes), last = [...all].reverse().find(l => ASK.test(l) || KEPT.test(l)), m = last ? ASK.exec(last) : null
  return { note: noteOnly(all.filter(l => !isOurs(l)).join(' ')), declined_because: [...all].reverse().find(l => l.startsWith(WHY))?.slice(WHY.length) || null, cancel_asked: m ? { on: m[1], why: m[2] || null } : null }
}
const put = (notes: string | null | undefined, line: string) => [...lines(notes).filter(Boolean), line].join('\n')
export const withReason = (notes: string | null | undefined, why: string) => (clean(why, 200) ? put(notes, WHY + clean(why, 200)) : notes ?? null)
export const withCancelAsk = (notes: string | null | undefined, on: string, why: string | null) => put(notes, `Asked to cancel on ${on}${why && clean(why, 200) ? ': ' + clean(why, 200) : ''}`)
export const withCancelRefused = (notes: string | null | undefined, on: string) => put(notes, `Not cancelled on ${on}`)
/** The day a manager said no to cancelling it, when that is the last word; else null. */
export const keptOn = (notes: string | null | undefined): string | null => { const last = [...lines(notes)].reverse().find(l => ASK.test(l) || KEPT.test(l)); return last ? KEPT.exec(last)?.[1] ?? null : null }
