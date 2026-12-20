import { parseClock } from '@/lib/aria/proactive/schedule'

/**
 * OTHER-AI-45 P4 — NAMED ROLES THAT WORK VENUE HOURS (Perplexity "Teammates", Genspark's named AI employee,
 * Monday.com's agent builder — flipped). Their agents are personas running 24/7 on borrowed data; Aria's roles
 * are a NAME + one of the built-in JOB SKILLS (code runners on the ledger, $0) + a STANDING SCHEDULE on the
 * venue's own clock + the existing gates. Composed from parts that already exist — no fourth engine:
 *   skill      src/lib/aria/skills/registry.ts      (what the role does — reads, drafts, never sends)
 *   schedule   aria_user_tasks.schedule              (standing-jobs-scan fires it at the venue's hour)
 *   rules      aria_standing_rules / grants          (anything it proposes still meets the owner's rules)
 * A role never sends, spends, posts or changes stock, prices or the roster: drafts and proposals only.
 */
export interface RoleTemplate {
  id: 'closer' | 'buyer' | 'roster_keeper' | 'host'
  name: string
  skill: string
  schedule: string
  /** What the owner is told the role will do, in the role's own words. */
  duty: string
}

export const ROLE_TEMPLATES: readonly RoleTemplate[] = [
  { id: 'closer', name: 'The Closer', skill: 'close', schedule: 'daily_21:00',
    duty: 'runs the end-of-day close — takings, payment split, refunds, voids, best sellers and the cash drawer' },
  { id: 'buyer', name: 'The Buyer', skill: 'order', schedule: 'mon_07:00',
    duty: 'drafts the supplier order from stock on hand and the last 28 days of sales — drafts only, nothing is sent' },
  { id: 'roster_keeper', name: 'The Roster Keeper', skill: 'roster', schedule: 'thu_10:00',
    duty: 'rolls next week\'s roster forward, skips leave and prices it against the award — a proposal, never saved or published' },
  { id: 'host', name: 'The Host', skill: 'regulars', schedule: 'daily_06:30',
    duty: 'gives you the walk-in regulars brief before you open — who usually comes in today and their usual order' },
]

const ROLE_WORD = /\b(closer|closing (?:manager|person)|buyer|purchasing (?:manager|person)|roster[- ]?keeper|rostering (?:manager|person)|host|pre-?shift host)\b/i
const HIRE = /\b(hire|recruit|onboard)\b[\s\S]{0,30}?\b(?:a|an|the|my|me a)?\s*/i
const VERB_AGENT = /\b(set ?up|create|make|add|start|get|give me|i(?:'d| would)? (?:want|like|need))\b[\s\S]{0,30}?\b(closer|buyer|roster[- ]?keeper|host)\s+(agent|role|teammate|bot)\b/i

function roleOf(word: string): RoleTemplate | null {
  const w = word.toLowerCase()
  if (/closer|closing/.test(w)) return ROLE_TEMPLATES[0]
  if (/buyer|purchasing/.test(w)) return ROLE_TEMPLATES[1]
  if (/roster/.test(w)) return ROLE_TEMPLATES[2]
  if (/host/.test(w)) return ROLE_TEMPLATES[3]
  return null
}

/** "Hire a closer" / "set up a buyer agent at 6am". Pure and strict; a question is never a hire. */
export function parseRoleRequest(message: string): { role: RoleTemplate; schedule: string } | null {
  const m = message.trim()
  if (m.length > 200 || /\?\s*$/.test(m)) return null
  let word: string | null = null
  const v = m.match(VERB_AGENT)
  if (v) word = v[2]
  else if (HIRE.test(m)) { const r = m.match(ROLE_WORD); if (r && m.indexOf(r[0]) > m.search(HIRE)) word = r[1] }
  if (!word) return null
  const role = roleOf(word)
  if (!role) return null
  // An explicit time ("at 10pm") moves the role's hour; the day pattern stays the role's own.
  const at = m.match(/\bat\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i)
  const clock = at ? parseClock(at[0]) : null
  const schedule = clock == null ? role.schedule : role.schedule.replace(/_\d{2}:\d{2}$/, '_' + String(Math.floor(clock / 60)).padStart(2, '0') + ':' + String(clock % 60).padStart(2, '0'))
  return { role, schedule }
}
