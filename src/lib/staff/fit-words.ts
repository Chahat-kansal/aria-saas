/** TEAM-7 — while a shift is in the hand: can each person take it, in a word. The sentence behind the word is who-is-free's own. Pure. */
import { whyNotFree, type FreeCheck } from './who-is-free'

export interface Fit { ok: boolean; word: string; why: string | null }
export function fitFor(staffId: string, start: string, end: string, c: FreeCheck, ignore: string[] = [], brk = 0): Fit {
  const why = whyNotFree(staffId, start, end, c, ignore, brk)
  if (!why) return { ok: true, word: 'Free', why: null }
  const word = why.startsWith('on leave') ? 'On leave' : why.startsWith('has asked') ? 'Asked off' : why.startsWith("can't work") ? 'Can’t work' : why.startsWith('already') ? 'Clash' : why.includes('hours off') ? 'Short rest' : why.includes('cleared') ? (c.untrained?.has(staffId) ? 'Not trained' : 'Not cleared') : why.startsWith('would go past') ? 'Too many hours' : 'Not free'
  return { ok: false, word, why }
}
