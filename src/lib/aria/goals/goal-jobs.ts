export const MAX_GOAL_JOBS = 4
/** One job per line; bullets and numbers are only layout. Pure. */
export function parseGoalJobs(text: string): { list: string[] } | { error: string } {
  const list = [...new Set(text.split('\n').map(l => l.replace(/^\s*(?:[-*•–]|\d{1,2}[.)])\s+/, '').trim()).filter(l => l.length >= 6))]
  if (list.length === 0) return { error: 'Write at least one job, one per line.' }
  if (list.length > MAX_GOAL_JOBS) return { error: 'Up to ' + MAX_GOAL_JOBS + ' jobs at a time. You wrote ' + list.length + '.' }
  return { list }
}
