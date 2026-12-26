/**
 * TEAM-8 — "when do I work next", in the words for each case. Finished for the week and never rostered both used to read "Nothing rostered yet",
 * which told somebody who had just worked 38 hours that they had no job. Pure and client-safe.
 */
import { addDaysYmd } from '@/lib/date-au'

export type NextCase = 'now' | 'today' | 'this_week' | 'next_week' | 'later' | 'finished' | 'not_on' | 'never'
/** The five questions behind the eight wordings: today, later this week, further ahead, the week is done, never rostered. */
export const answerOf = (c: NextCase): 'today' | 'this-week' | 'later' | 'week-done' | 'never' => ({ now: 'today', today: 'today', this_week: 'this-week', next_week: 'later', later: 'later', finished: 'week-done', not_on: 'week-done', never: 'never' } as const)[c]
export interface NextUp { case: NextCase; title: string; /** Said under the title; null when the shift itself says the rest. */ words: string | null }
export function nextUp(i: {
  today: string; /** This week's Monday. */ monday: string
  /** The next shift they are still on, or the one running now. Venue wall clock. */ next: { start_time: string } | null; running?: boolean
  /** They had a shift earlier this week. */ worked: boolean; /** Next week's roster is published. */ next_out: boolean; /** This week's is. */ this_out: boolean; /** They were on a published roster in the last four weeks. */ lately: boolean; /** They have been on a roster, or clocked in, before. */ ever: boolean
}): NextUp {
  if (i.next) {
    const d = i.next.start_time.slice(0, 10)
    if (i.running) return { case: 'now', title: 'You are on now', words: null }
    if (d <= i.today) return { case: 'today', title: 'You work today', words: null }
    if (d < addDaysYmd(i.monday, 7)) return { case: 'this_week', title: d === addDaysYmd(i.today, 1) ? 'You work tomorrow' : 'You work again this week', words: null }
    const soon = d < addDaysYmd(i.monday, 14), done = i.worked ? 'You have finished this week. ' : 'Nothing for you this week. '
    return { case: soon ? 'next_week' : 'later', title: soon ? 'You work next week' : 'Your next shift is further ahead', words: done + (soon ? 'Your first shift next week:' : 'Your next one:') }
  }
  const wait = i.next_out ? 'Next week’s roster is out and you are not on it.' : 'Next week’s roster is not out yet. Your shifts show here as soon as it is.'
  if (i.worked) return { case: 'finished', title: 'You have finished for this week', words: wait }
  if (!i.ever) return { case: 'never', title: 'You have not been rostered yet', words: 'Your first shift shows here as soon as your manager publishes a roster with you on it.' }
  if (!i.lately) return { case: 'never', title: 'You are not on any roster', words: 'You have had no shifts in the last four weeks. The next one shows here as soon as it is published. Ask your manager if you were expecting one.' }
  return { case: 'not_on', title: 'You have no shifts coming up', words: `${i.this_out ? 'You are not on this week’s roster. ' : 'This week’s roster is not out. '}${wait}` }
}
