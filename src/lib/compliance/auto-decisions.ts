/**
 * M16 ADM-DISCLOSURE-1 — every place where Aria makes a decision about a person, or does a real part of making one. Pure and client-safe.
 *
 * Why: from 10 December 2026 a privacy policy that has to follow APP 1 must say which decisions a computer program makes, or substantially and directly
 * helps make, where they could significantly affect someone, and what kinds of personal information it uses (APP 1.7 and 1.8, oaic.gov.au, read 1 Jan 2027).
 *
 * RULES FOR THIS LIST: it says what the code does, no more. `file` is the code that decides; auto-decisions.test.ts fails if that file goes, or if a new
 * automatic switch appears that nobody has placed here. Nothing here says whether the law applies to a business: that is for the owner and their adviser.
 */
export type SwitchKey = 'timesheets' | 'swaps' | 'early_pay' | 'early_limit' | 'publish' | 'stops' | 'build' | 'hiring' | 'loyalty'
export interface AutoDecision {
  key: SwitchKey
  /** decides = it happens with nobody looking. helps = a person decides, using what Aria put in front of them. */
  part: 'decides' | 'helps'
  title: string
  /** For the owner. */ what: string
  /** Who it is about, and the information it uses. */ about: string; uses: string[]
  /** What happens when the rule is not met: a person, or something else. */ otherwise: string
  /** The sentence for the owner's own policy. */ words: string
  href: string; file: string
}
export const AUTO_DECISIONS: AutoDecision[] = [
  { key: 'timesheets', part: 'decides', title: 'Approving timesheets', about: 'your staff', uses: ['rostered shifts', 'clock-in and clock-out times', 'breaks'],
    what: 'A timesheet that matches the roster, inside the minutes you chose, approves itself. The hours are never cut.', otherwise: 'Anything else waits for you.',
    words: 'approving a staff timesheet, when the hours worked match the roster closely', href: '/dashboard/staff/timesheets', file: 'src/lib/staff/timesheet-auto.ts' },
  { key: 'swaps', part: 'decides', title: 'Approving shift swaps', about: 'your staff', uses: ['rostered shifts', 'pay rates', 'weekly hours', 'job'],
    what: 'A swap both people agreed to goes through, if it adds no more to wages than you allowed and nobody passes 38 hours.', otherwise: 'Anything else waits for you.',
    words: 'approving a shift swap that both staff members have agreed to', href: '/dashboard/staff/rules', file: 'src/lib/staff/swap-auto.ts' },
  { key: 'early_pay', part: 'decides', title: 'Approving early pay', about: 'your staff', uses: ['hours worked', 'pay already earned', 'early pay already taken', 'age'],
    what: 'A request inside your limits is approved without waiting for you. You still make the payment yourself.', otherwise: 'A request over your limits is refused.',
    words: 'approving a staff request to be paid early for wages already earned, inside limits we set', href: '/dashboard/staff/payroll', file: 'src/lib/staff/early-pay-store.ts' },
  { key: 'early_limit', part: 'decides', title: 'Refusing early pay over your limits', about: 'your staff', uses: ['hours worked', 'pay already earned', 'early pay already taken', 'age'],
    what: 'A request for more than your limits allow is refused on the spot, and the person sees the most they can ask for.', otherwise: 'You can change the limits.',
    words: 'refusing a staff request for early pay that is over limits we set', href: '/dashboard/staff/payroll', file: 'src/lib/staff/early-pay-store.ts' },
  { key: 'publish', part: 'decides', title: 'Publishing the roster', about: 'your staff', uses: ['availability', 'approved leave', 'contract hours', 'job and training', 'past shifts'],
    what: 'Aria builds the week and shows it to staff on the day you chose, if it finds no problem.', otherwise: 'It holds the roster back and tells you why.',
    words: 'deciding who is rostered to work, and when', href: '/dashboard/staff/roster', file: 'src/lib/staff/auto-roster-run.ts' },
  { key: 'stops', part: 'decides', title: 'Stopping a shift that breaks a rule', about: 'your staff', uses: ['rostered shifts', 'rest between shifts', 'weekly hours', 'certificates and training'],
    what: 'A swap or an open shift is refused when it breaks a rule you made firm.', otherwise: 'You can change the rule, or put the shift in yourself.',
    words: 'refusing a shift swap or an open shift that would break a rest, hours, certificate or training rule', href: '/dashboard/staff/rules', file: 'src/lib/staff/roster-check-load.ts' },
  { key: 'build', part: 'helps', title: 'Drafting the roster', about: 'your staff', uses: ['availability', 'approved leave', 'contract hours', 'job and training', 'past shifts'],
    what: 'Aria drafts the week. Staff see nothing until you publish it.', otherwise: 'You publish it, change it or throw it away.',
    words: 'drafting the staff roster, which a manager checks and publishes', href: '/dashboard/staff/roster', file: 'src/lib/staff/auto-roster-run.ts' },
  { key: 'hiring', part: 'helps', title: 'Summing up job applications', about: 'people who apply', uses: ['what they wrote in the application'],
    what: 'When you ask, Aria picks out what an applicant wrote about each thing you are looking for. It never scores, ranks or turns anyone down.', otherwise: 'Every step is yours.',
    words: 'picking out what a job applicant wrote about the things we are looking for, which a person reads before deciding', href: '/dashboard/staff/hiring', file: 'src/lib/staff/hiring-store.ts' },
  { key: 'loyalty', part: 'helps', title: 'Flagging odd loyalty activity', about: 'loyalty members', uses: ['points earned and used', 'referrals', 'contact details shared between accounts'],
    what: 'Aria flags a member whose points move in an unusual way. It takes nothing away.', otherwise: 'You decide what to do about it.',
    words: 'flagging unusual activity on a loyalty account, which a person looks into', href: '/dashboard/loyalty', file: 'src/lib/loyalty/fraud.ts' },
]
export interface InUse { on: Record<SwitchKey, boolean> }
export const inUse = (s: InUse) => AUTO_DECISIONS.filter(d => s.on[d.key])
const list = (a: string[]) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

/** A paragraph the owner can start their own policy from. Only what is switched on. '' = nothing to say. */
export function policyWords(s: InUse, business: string, contact: string | null): string {
  const on = inUse(s), decides = on.filter(d => d.part === 'decides'), helps = on.filter(d => d.part === 'helps')
  if (!on.length) return ''
  const uses = [...new Set(on.flatMap(d => d.uses))]
  return [
    'Automated decisions',
    `${business || 'We'} ${business ? 'uses' : 'use'} a computer program called Aria to help run the business.`,
    decides.length ? `The program makes these decisions by itself, following rules we set:\n${decides.map(d => `- ${d.words}`).join('\n')}` : '',
    helps.length ? `The program helps with these, and a person decides:\n${helps.map(d => `- ${d.words}`).join('\n')}` : '',
    `To do this it uses ${list(uses)}.`,
    `If one of these decisions affects you, you can ask for a person to look at it again${contact ? `: ${contact}` : ''}.`,
  ].filter(Boolean).join('\n\n')
}
