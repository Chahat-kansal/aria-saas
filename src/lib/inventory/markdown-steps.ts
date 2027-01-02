/** BEAT-THEM-2 — when to start, how little to start with, and when to go deeper: from how this item really sells between now and closing time. Counted, not guessed; no AI. */
import { nearest5 } from './markdown-learning-rules'

export interface Mark { product_id: string; date: string; pct: number; /** Minute of the shop's day it went on. */ minute: number }
export interface Now { minute: number; /** Null = the closing time is not known. */ close: number | null; left: number; /** What usually sells from this time to closing on this weekday, without a markdown. Null = too few of those days. */ usual: number | null; usualDays: number; mark: Mark | null; /** Sold since the mark went on. */ since: number; /** The deepest this item should go: the learned discount or the shop's rule, never under the floor. */ most: number; /** Minute the shop's own rule begins. */ rule: number }
export type Do = 'leave' | 'start' | 'keep' | 'deepen' | 'end' | 'rule'
export interface Step { do: Do; pct: number; why: string; /** When to look again, as a minute of the day. */ again: number | null }
/** No markdown earlier than this before closing, this long to see what a price does, and the last stretch where the deepest goes straight on. */
export const EARLIEST = 300, SEE = 45, LAST = 60, MIN_DAYS = 3
const clock = (m: number) => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m % 1440 >= 720 ? 'pm' : 'am'}`
/** A third, two thirds, all of it: 15, 35, 50 for a rule of 50. */
export const ladder = (most: number): number[] => (most <= 10 ? (most > 0 ? [most] : []) : [...new Set([Math.max(10, nearest5(most / 3)), nearest5((most * 2) / 3), most])].filter(p => p <= most).sort((a, b) => a - b))
const n = (x: number) => String(Math.round(x))
export function nextStep(s: Now): Step | null {
  const to = s.close === null ? null : s.close - s.minute, steps = ladder(s.most)
  // Without a closing time, stock left or anything to take off, there is no timing to give.
  if (to === null || to <= 0 || s.left <= 0 || !steps.length) return null
  if (s.mark) {
    const gone = s.minute - s.mark.minute, next = steps.find(p => p > s.mark!.pct) ?? null
    if (to > LAST && gone < SEE) return { do: 'keep', pct: s.mark.pct, again: s.mark.minute + SEE, why: `${s.mark.pct}% went on at ${clock(s.mark.minute)}. Give it until ${clock(s.mark.minute + SEE)} before going lower.` }
    const ahead = gone > 0 ? (s.since / gone) * to : 0, pace = `${n(s.since)} sold since ${clock(s.mark.minute)}, and ${n(s.left)} ${s.left === 1 ? 'is' : 'are'} left`
    if (ahead >= s.left) return { do: 'keep', pct: s.mark.pct, again: s.minute + SEE, why: `${pace}. At this speed they all go by ${clock(s.close!)}, so ${s.mark.pct}% is enough.` }
    if (next === null) return { do: 'end', pct: s.mark.pct, again: null, why: `${pace}. ${s.mark.pct}% is as low as this item should go.` }
    const p = to <= LAST ? s.most : next
    return { do: 'deepen', pct: p, again: s.minute + SEE, why: `${pace}. At this speed ${n(Math.max(1, s.left - ahead))} would still be here at ${clock(s.close!)}.` }
  }
  if (s.usual === null || s.usualDays < MIN_DAYS) return s.minute >= s.rule ? null : { do: 'rule', pct: 0, again: s.rule, why: `Nothing yet. Aria has too few of these weekdays to know when to start, so it waits for your own rule at ${clock(s.rule)}.` }
  if (s.usual >= s.left) return { do: 'leave', pct: 0, again: s.minute + SEE, why: `About ${n(s.usual)} usually sell between now and ${clock(s.close!)}, and ${n(s.left)} ${s.left === 1 ? 'is' : 'are'} left. No discount needed.` }
  if (to > EARLIEST) return { do: 'leave', pct: 0, again: s.close! - EARLIEST, why: `Too early. Look again at ${clock(s.close! - EARLIEST)}.` }
  const p = to <= LAST ? s.most : steps[0]
  return { do: 'start', pct: p, again: s.minute + SEE, why: `About ${n(s.usual)} usually sell between now and ${clock(s.close!)}, and ${n(s.left)} are left. ${to <= LAST ? 'There is no time for small steps.' : 'Start small; go lower only if they do not move.'}` }
}
