/**
 * TEAM-3 — onboarding rules. Pure and client-safe.
 *
 * Read on official pages on 24 Dec 2026 (RUN-TEAM-3.md, L12 to L18):
 *  - every new employee gets the Fair Work Information Statement; every new casual also gets the Casual one; a new fixed-term
 *    contract also needs the Fixed Term one. Giving a link to the page is allowed.
 *  - casual statement again: under 15 employees, after 12 months. Everyone else, after 6 months, 12 months, then yearly.
 *  - a casual can ask to become permanent after 6 months (12 in a business under 15); the answer is due in writing in 21 days.
 *  - an electronic signature needs a method that identifies the person and shows they approve, reliable enough for the
 *    purpose, and the other side agreeing to sign that way.
 * No tax file number is asked for, accepted or stored anywhere here.
 */
export const STATEMENTS = {
  fwis: { name: 'Fair Work Information Statement', url: 'https://www.fairwork.gov.au/employment-conditions/information-statements/fair-work-information-statement' },
  ceis: { name: 'Casual Employment Information Statement', url: 'https://www.fairwork.gov.au/employment-conditions/information-statements/casual-employment-information-statement' },
  ftcis: { name: 'Fixed Term Contract Information Statement', url: 'https://www.fairwork.gov.au/employment-conditions/information-statements' },
} as const
export type StatementId = keyof typeof STATEMENTS
export const statementsFor = (employmentType: string | null, fixedTerm: boolean): StatementId[] => ['fwis', ...(employmentType === 'casual' ? ['ceis' as const] : []), ...(fixedTerm ? ['ftcis' as const] : [])]

export const AGREE_WORDS = 'I have read this document. I agree to it, and I agree to sign it electronically. The name and signature are mine.'
export const DEFAULT_MESSAGE = 'Hi {{first_name}}, welcome to {{business}}. Please fill in your details and sign your paperwork here before your first shift: {{link}}'
export const LINK_DAYS = 21

export interface Template { id: string; name: string; kind: 'contract' | 'policy'; body: string }
export interface OnboardingSettings {
  templates: Template[]; checklist: string[]; message: string
  /** Fewer than 15 employees. null = the owner has not said, so nothing that depends on it is worked out. */
  small_business: boolean | null
  default_fund: { name: string; usi: string } | null
}
export interface PackDoc { id: string; name: string; kind: 'contract' | 'policy'; /** Emptied once signed: the signed copy holds it. */ text: string; hash: string; signed: { at: string; name: string; drawn: boolean; file: string; record_hash: string } | null }
export interface Pack {
  id: string; v: number; staff_member_id: string; created_at: string; expires_on: string; closed_at: string | null; finished_at: string | null
  employment_type: string | null; fixed_term: boolean; first_shift: string
  docs: PackDoc[]
  details_at: string | null; bank_at: string | null; bank_last3: string | null
  tax: { how: 'online' | 'paper'; at: string } | null
  super: { choice: 'own' | 'default' | 'unsure'; at: string } | null
  statements: Partial<Record<StatementId, { opened_at: string | null; have_it_at: string | null }>>
  work_rights_on: string | null; tax_seen_on: string | null
  checklist: Array<{ text: string; done_on: string | null }>
}
export interface CasualRequest { id: string; asked_on: string; answered_on: string | null; answer: 'yes' | 'no' | null; words: string }
export interface OnboardingDoc { settings: OnboardingSettings; packs: Record<string, Pack>; given: Record<string, Partial<Record<StatementId, string[]>>>; casual: Record<string, CasualRequest[]> }

export const STARTER_TEMPLATES: Template[] = [
  { id: 'casual', name: 'Casual employment letter', kind: 'contract', body: `{{business}} (ABN {{abn}}) offers {{full_name}} casual work as {{position}}, starting {{start_date}}.

1. Casual work. There is no firm advance commitment to ongoing work. Shifts are offered as they are needed and you can say yes or no to each one.
2. Pay. Your base rate is {{pay_rate}} an hour. Casual loading, penalty rates and any allowances are paid as the award that covers this job requires. You will never be paid less than that award.
3. Super is paid on top of your wages to the fund you choose.
4. Your shifts, breaks and hours follow the award and the roster.
5. Ending this job. Either of us can end it by telling the other. You are paid for all work done.
6. Keep private information about customers, staff and the business private.
7. The National Employment Standards and the award apply to you. Where this letter gives less, they apply instead.` },
  { id: 'permanent', name: 'Full-time or part-time employment letter', kind: 'contract', body: `{{business}} (ABN {{abn}}) offers {{full_name}} {{employment_type}} employment as {{position}}, starting {{start_date}}.

1. Hours. Your ordinary hours are {{week_hours}} a week. Your days and times are on the roster and, if you are part-time, are agreed with you in writing.
2. Pay. Your base rate is {{pay_rate}} an hour. Penalty rates, overtime and allowances are paid as the award that covers this job requires. You will never be paid less than that award.
3. Super is paid on top of your wages to the fund you choose.
4. Leave. You build up annual leave and paid sick and carer's leave under the National Employment Standards.
5. Notice to end this job is what the National Employment Standards or the award requires, whichever is more.
6. Keep private information about customers, staff and the business private.
7. The National Employment Standards and the award apply to you. Where this letter gives less, they apply instead.` },
  { id: 'house', name: 'House rules', kind: 'policy', body: `How we work at {{business}}.

- Be ready to start at your rostered time. If you are running late or cannot come in, tell us as early as you can.
- Clock on when you start, off when you finish, and record your breaks.
- Treat customers and each other with respect. Bullying, harassment and discrimination are not accepted. Tell the owner if you see it or it happens to you.
- Work safely. Tell us straight away about an injury, a near miss or anything broken.
- Keep the till, stock and customer details safe.` },
]
export const STARTER_CHECKLIST = ['Uniform given', 'Shown around: exits, first aid kit, fire extinguisher', 'Shown how to clock on and off', 'First shift booked with someone to work beside']

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})

export function normaliseSettings(raw: unknown): OnboardingSettings {
  const r = obj(raw), f = obj(r.default_fund)
  const templates = (Array.isArray(r.templates) ? r.templates : STARTER_TEMPLATES).slice(0, 12).flatMap(t => { const x = obj(t); return str(x.id, 40) && str(x.name, 80).trim() ? [{ id: str(x.id, 40), name: str(x.name, 80).trim(), kind: x.kind === 'policy' ? 'policy' as const : 'contract' as const, body: str(x.body, 12000) }] : [] })
  return {
    templates, checklist: (Array.isArray(r.checklist) ? r.checklist : STARTER_CHECKLIST).map(c => str(c, 120).trim()).filter(Boolean).slice(0, 20),
    message: str(r.message, 600).trim() || DEFAULT_MESSAGE, small_business: typeof r.small_business === 'boolean' ? r.small_business : null,
    default_fund: str(f.name, 100).trim() ? { name: str(f.name, 100).trim(), usi: str(f.usi, 30).trim() } : null,
  }
}
export function normaliseOnboarding(raw: unknown): OnboardingDoc {
  const r = obj(raw)
  return { settings: normaliseSettings(r.settings), packs: obj(r.packs) as Record<string, Pack>, given: obj(r.given) as OnboardingDoc['given'], casual: obj(r.casual) as OnboardingDoc['casual'] }
}

/** Fills {{tags}}. Anything with no value is listed, never left as a blank in something a person signs. */
export function fillTemplate(body: string, vars: Record<string, string | null | undefined>): { text: string; missing: string[] } {
  const missing = new Set<string>()
  const text = body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_m, k: string) => { const v = vars[k]; if (v == null || !String(v).trim()) { missing.add(k); return '____' } return String(v) })
  return { text: text.trim(), missing: [...missing] }
}
export const TAG_WORDS: Record<string, string> = { business: 'business name', abn: 'ABN', full_name: 'full name', first_name: 'first name', position: 'job title', start_date: 'start date', pay_rate: 'pay rate', week_hours: 'agreed weekly hours', employment_type: 'employment type', link: 'link' }

export interface StepState { id: string; label: string; done: boolean }
/** What the new person still has to do themselves. */
export function starterSteps(p: Pack): StepState[] {
  return [
    { id: 'details', label: 'Your details', done: !!p.details_at },
    { id: 'statements', label: 'Your rights at work', done: statementsFor(p.employment_type, p.fixed_term).every(s => !!p.statements[s]?.have_it_at) },
    { id: 'sign', label: 'Read and sign', done: p.docs.every(d => !!d.signed) },
    { id: 'bank', label: 'Where your pay goes', done: !!p.bank_at },
    { id: 'tax', label: 'Tax', done: !!p.tax },
    { id: 'super', label: 'Super', done: !!p.super },
  ]
}
/** What only the owner can do. */
export function ownerSteps(p: Pack): StepState[] {
  return [
    { id: 'work_rights', label: 'Right to work in Australia checked', done: !!p.work_rights_on },
    { id: 'tax_seen', label: 'Tax declaration received', done: !!p.tax_seen_on },
    ...p.checklist.map((c, i) => ({ id: 'check:' + i, label: c.text, done: !!c.done_on })),
  ]
}
export const linkOpen = (p: Pack, today: string) => !p.closed_at && today <= p.expires_on

export function addMonths(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10)
}
/** The latest date a casual's statement fell due and was not given again. null = nothing due, or not known (see `unknown`). */
export function casualStatementDue(p: { start_date: string | null; small: boolean | null; given: string[] }, today: string): { due: string | null; next: string | null; unknown: string | null } {
  const last = [...p.given].sort().pop() ?? null
  if (!p.start_date) return { due: null, next: null, unknown: 'No start date on file, so Aria cannot tell when it is due.' }
  if (!last) return { due: p.start_date, next: null, unknown: null }
  if (p.small === null) return { due: null, next: null, unknown: 'Say above whether you have fewer than 15 employees: the dates depend on it.' }
  const marks = p.small ? [12] : [6, ...Array.from({ length: 40 }, (_, i) => 12 * (i + 1))]
  const dates = marks.map(m => addMonths(p.start_date!, m)), passed = dates.filter(d => d <= today).pop() ?? null
  return { due: passed && last < passed ? passed : null, next: dates.find(d => d > today) ?? null, unknown: null }
}
export function casualChoice(p: { start_date: string | null; small: boolean | null }): string | null {
  return p.start_date && p.small !== null ? addMonths(p.start_date, p.small ? 12 : 6) : null
}
export const ANSWER_DAYS = 21
