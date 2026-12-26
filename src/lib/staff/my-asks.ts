/**
 * TEAM-8 — the shift changes one person is part of, as their app says them: which shift each is about, and who is being waited on. An ask about one
 * shift used to change the words on another ("Asked the team"), because only "have I asked anything" was looked at. Pure.
 */
import { requestWords, stageOf, type RequestKind, type ShiftRequest } from './shift-requests'

export interface MyAsk { id: string; words: string; message: string | null; mine: boolean; stage: 'owner' | 'colleague'; kind: RequestKind; /** The shift given away, or the open one asked for. */ shift_id: string; /** "Ben", "someone who is free", "your manager". */ waiting_for: string }
/** `theirs` says whether an offer made to everyone is one this person could take. */
export function myAsks(live: ShiftRequest[], me: string, name: (id: string | null) => string, theirs: (r: ShiftRequest) => boolean): MyAsk[] {
  return live.filter(r => stageOf(r) !== 'done' && (r.requester_id === me || (r.target_id === me && r.detail.peer !== 'no') || (!r.target_id && r.detail.peer === 'waiting' && theirs(r)))).map(r => {
    const stage = stageOf(r) as 'owner' | 'colleague'
    return { id: r.id, words: requestWords(r, name).replace(/^You wants/, 'You asked for').replace(/^You is/, 'You are'), message: r.detail.message, mine: r.requester_id === me, stage, kind: r.detail.kind, shift_id: r.detail.shift.shift_id, waiting_for: stage === 'owner' ? 'your manager' : r.target_id === me ? 'you' : r.target_id ? name(r.target_id) : 'someone who is free' }
  })
}
/** The ask about this one shift, and no other. */
export const askFor = (asks: MyAsk[], shiftId: string): MyAsk | null => asks.find(a => a.mine && a.kind !== 'claim' && a.shift_id === shiftId) ?? null

export interface OpenAsk { request_id: string; shift_id: string; start: string; end: string; role: string | null; state: 'waiting' | 'got' | 'missed'; /** What missing out means here. */ words: string }
const DAY = 86_400_000
/** Open shifts this person asked for: still waiting, and the answers of the last week for shifts still ahead. */
export function openAsks(all: ShiftRequest[], me: string, now: number, future: (start: string) => boolean): OpenAsk[] {
  return all.flatMap((r): OpenAsk[] => {
    const d = r.detail, s = d.shift; if (d.kind !== 'claim' || r.requester_id !== me || !future(s.start)) return []
    const base = { request_id: r.id, shift_id: s.shift_id, start: s.start, end: s.end, role: s.role }
    if (stageOf(r) !== 'done') return [{ ...base, state: 'waiting', words: 'Waiting for your manager' }]
    if (!d.closed_at || now - Date.parse(d.closed_at) > 7 * DAY) return []
    if (d.closed === 'approved') return [{ ...base, state: 'got', words: 'You got it' }]
    if (d.closed === 'filled') return [{ ...base, state: 'missed', words: 'Missed out: it went to someone else' }]
    return d.closed === 'declined' ? [{ ...base, state: 'missed', words: 'Missed out: your manager said no' }] : []
  }).sort((a, b) => a.start.localeCompare(b.start))
}
