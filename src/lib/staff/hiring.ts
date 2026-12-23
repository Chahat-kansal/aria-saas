/**
 * TEAM-3 — hiring rules. Pure and client-safe.
 *
 * Decided 29 Aug 2026 (ARIA-HIRING-AGENT-DECISION): no video interviews, no scores, no ranking, nobody turned down by a
 * machine. So: applications are listed in the order they arrived; every step is a person's tap; there is no code path that
 * moves or closes an application by itself. Fair Work protects applicants as well as staff (page read 24 Dec 2026), so a
 * question, a criterion or a reason that touches a protected attribute is stopped before it is asked or used.
 */
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export const PARTS = ['am', 'pm', 'eve'] as const
export const DAY_WORDS: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }
export const PART_WORDS: Record<string, string> = { am: 'Morning', pm: 'Afternoon', eve: 'Evening' }
export const SLOTS = DAYS.flatMap(d => PARTS.map(p => `${d}-${p}`))

export const STAGES = ['new', 'shortlisted', 'interview', 'trial', 'offer', 'hired', 'not_going_ahead', 'withdrawn'] as const
export type Stage = (typeof STAGES)[number]
export const STAGE_WORDS: Record<Stage, string> = { new: 'New', shortlisted: 'Shortlist', interview: 'Interview', trial: 'Paid trial', offer: 'Offer', hired: 'Hired', not_going_ahead: 'Not going ahead', withdrawn: 'Withdrew' }
export const isClosed = (s: Stage) => s === 'hired' || s === 'not_going_ahead' || s === 'withdrawn'

export type JobKind = 'casual' | 'part_time' | 'full_time'
export const KIND_WORDS: Record<JobKind, string> = { casual: 'Casual', part_time: 'Part-time', full_time: 'Full-time' }
export interface Job { id: string; title: string; kind: JobKind; about: string; pay_from_cents: number | null; pay_to_cents: number | null; /** What the owner is looking for, in their words. The only thing a summary is made against. */ criteria: string[]; questions: Array<{ id: string; text: string }>; /** Serving alcohol by law needs an adult. */ over_18: boolean; open: boolean; created_at: string }
export interface Interview { times: string[]; place: string; chosen: string | null }
export interface Trial { start: string; end: string; rate_cents: number; place: string; answer: 'yes' | 'no' | null; seen: string }
export interface Offer { position: string; kind: JobKind; start_date: string; rate_cents: number; words: string; answer: 'yes' | 'no' | null; answered_at: string | null }
export interface SummaryRow { criterion: string; said: string | null; quote: string | null }
export interface Application {
  id: string; v: number; job_id: string; at: string; name: string; email: string; phone: string; about: string; available: string[]; answers: Record<string, string>
  work_ok: boolean; over_18: boolean | null; file: { path: string; kind: string } | null
  stage: Stage; history: Array<{ at: string; by: 'owner' | 'applicant'; what: string }>; notes: Array<{ at: string; text: string }>
  interview: Interview | null; trial: Trial | null; offer: Offer | null; summary: { at: string; rows: SummaryRow[]; left_out: boolean } | null
  reason: string | null; told: boolean; staff_member_id: string | null
}
export interface HiringSettings { on: boolean; ai_on: boolean; messages: Record<'interview' | 'trial' | 'offer', string> }
export interface HiringDoc { settings: HiringSettings; jobs: Record<string, Job>; apps: Record<string, Application> }
export const DEFAULT_MESSAGES: HiringSettings['messages'] = {
  interview: 'Hi {{first_name}}, thanks for applying at {{business}}. We would like to meet you. Please pick a time here: {{link}}',
  trial: 'Hi {{first_name}}, we would like to offer you a paid trial shift at {{business}}. The details are here, please say yes or no: {{link}}',
  offer: 'Hi {{first_name}}, we would like to offer you the job at {{business}}. Please read the offer and answer here: {{link}}',
}
export const MAX_LIVE = 300

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
export function normaliseHiring(raw: unknown): HiringDoc {
  const r = obj(raw), s = obj(r.settings), m = obj(s.messages)
  const word = (k: keyof HiringSettings['messages']) => (typeof m[k] === 'string' && (m[k] as string).trim() ? (m[k] as string).slice(0, 600) : DEFAULT_MESSAGES[k])
  return { settings: { on: s.on === true, ai_on: s.ai_on === true, messages: { interview: word('interview'), trial: word('trial'), offer: word('offer') } }, jobs: obj(r.jobs) as Record<string, Job>, apps: obj(r.apps) as Record<string, Application> }
}

// ── what may not be asked, weighed or used ──
const FINE = /\b(18 (years )?(or|and) (over|older)|over 18|work(place)?,? health (and|&) safety|health (and|&) safety|occupational health|food health|working with (children|kids)( check)?|single[- ](origin|malt|shot)|family[- ](run|owned|friendly|business|restaurant|cafe)|flat whites?|white (wine|chocolate)|(long|short) blacks?|black (coffee|tea)|aged care|disability support|child ?care (centre|worker|experience|work)|(asian|indian|african|european)( \w+)? (food|cuisine|cooking|kitchen|restaurant|grocery)|old[- ]fashioned|sex on the beach|age verification|check(ing)? (the )?(customers?'?s? )?(id|age))\b/gi
const TOPICS: Array<[string, RegExp]> = [
  ['age', /\b(age[ds]?|(how|too|bit|quite|very) old|older|young(er)?|youthful|elderly|date of birth|birth ?day|birth year|mature[- ]aged?)\b/i],
  ['family, pregnancy or marriage', /\b(married|marital|husband|wife|spouse|(your|a|their|his|her) partner|divorced|kids?|child(ren|care)?|pregnan\w*|baby|babies|breast ?feeding|famil(y|ies)|carer|caring responsibilities)\b/i],
  ['race or where someone is from', /\b(race|racial|ethnic\w*|nationalit(y|ies)|native|accent|skin|white|black|asian|indian|indigenous|aboriginal|foreign\w*|immigrants?|migrants?|where (are|were) you (from|born)|country of birth|born in)\b/i],
  ['visa details', /\b(visas?|passport|citizen(ship)?|residency)\b/i],
  ['religion', /\b(religio\w*|church|mosque|temple|muslim|islam\w*|christian\w*|catholic|jewish|hindu\w*|buddhis\w*|sikh\w*|hijab|turban|faith)\b/i],
  ['sex, gender or sexual orientation', /\b(sex(ual\w*)?|gender|male|female|man|woman|men|women|girls?|boys?|lad(y|ies)|gay|lesbian|bisexual|transgender|trans|queer|intersex)\b/i],
  ['health or disability', /\b(health|disab\w*|illness\w*|sick\w*|medical|medication|medicine|mental|depress\w*|anxiety|injur\w*|diabet\w*|epilep\w*|autis\w*|adhd|wheelchair|overweight|attractive|good[- ]looking|appearance)\b/i],
  ['union or politics', /\b(union|politic\w*|labor party|liberal party|vote[ds]?)\b/i],
  ['family violence', /\b(domestic violence|family violence|abus\w*)\b/i],
]
/** The protected subject a piece of text touches, or null. Errs on the side of asking the owner to reword. */
export function protectedTopic(text: string): string | null {
  const t = text.replace(FINE, ' ')
  return TOPICS.find(([, re]) => re.test(t))?.[0] ?? null
}
export const topicWords = (topic: string) => `This touches on ${topic}. An applicant is protected from being asked about it or judged on it. Ask about the work instead: what they can do, when they can work, what they have done before.`

/** What goes to the summary: the applicant's own words with any sentence about a protected subject taken out. */
export function safeText(text: string): { text: string; left_out: boolean } {
  const parts = text.split(/(?<=[.!?\n])\s+/), keep = parts.filter(p => !protectedTopic(p))
  return { text: keep.join(' ').trim(), left_out: keep.length !== parts.length }
}
const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Keeps a line only when its quote is really in what the applicant wrote. No score is accepted: there is nowhere to put one. */
export function checkSummary(raw: unknown, criteria: string[], source: string): SummaryRow[] {
  const rows = Array.isArray(obj(raw).rows) ? obj(raw).rows as unknown[] : [], hay = ' ' + flat(source) + ' '
  return criteria.map((criterion, i) => {
    const r = obj(rows.find(x => Number(obj(x).n) === i + 1)), quote = String(r.quote ?? '').trim().slice(0, 240), said = String(r.said ?? '').trim().slice(0, 240)
    const real = flat(quote).length > 2 && hay.includes(' ' + flat(quote) + ' ') && !protectedTopic(said) && !protectedTopic(quote)
    return { criterion, said: real && said ? said : null, quote: real ? quote : null }
  })
}

// ── the roster's real gaps ──
export interface Gap { start: string; end: string; role: string | null }
const partOf = (h: number) => (h < 12 ? 'am' : h < 17 ? 'pm' : 'eve')
/** The day-parts a shift touches. An end on the hour does not touch the next part. */
export function gapSlots(g: Gap): string[] {
  const d = DAYS[(new Date(g.start.slice(0, 10) + 'T12:00:00Z').getUTCDay() + 6) % 7], a = Number(g.start.slice(11, 13)) + Number(g.start.slice(14, 16)) / 60
  const end = Number(g.end.slice(11, 13)) + Number(g.end.slice(14, 16)) / 60, b = g.end.slice(0, 10) > g.start.slice(0, 10) ? 23.9 : end - 0.01
  const from = PARTS.indexOf(partOf(a)), to = Math.max(from, PARTS.indexOf(partOf(b)))
  return PARTS.slice(from, to + 1).map(p => `${d}-${p}`)
}
/** A count of facts, shown beside each person. The list is never sorted or filtered by it. */
export function gapFit(available: string[], gaps: Gap[]): { fits: number; of: number } {
  return { fits: gaps.filter(g => gapSlots(g).every(s => available.includes(s))).length, of: gaps.length }
}
export function availabilityWords(available: string[]): string {
  const out = DAYS.flatMap(d => { const p = PARTS.filter(x => available.includes(`${d}-${x}`)); return p.length ? [`${DAY_WORDS[d]} ${p.length === 3 ? 'all day' : p.map(x => PART_WORDS[x].toLowerCase()).join(' and ')}`] : [] })
  return out.length ? out.join(', ') : 'No times given'
}
export const payWords = (j: Pick<Job, 'pay_from_cents' | 'pay_to_cents'>): string | null => {
  const m = (c: number) => '$' + (c / 100).toFixed(2)
  return j.pay_from_cents ? (j.pay_to_cents && j.pay_to_cents > j.pay_from_cents ? `${m(j.pay_from_cents)} to ${m(j.pay_to_cents)} an hour` : `${m(j.pay_from_cents)} an hour`) + ', plus super' : null
}
/** What the applicant is shown about where they are up to. Never the owner's notes, reasons or summary. */
export function applicantWords(a: Application, business: string): string {
  if (a.stage === 'withdrawn') return 'You withdrew this application.'
  if (a.stage === 'not_going_ahead' && a.told) return `${business} is not going ahead with your application this time. Thank you for applying.`
  if (a.stage === 'hired') return `You have the job. ${business} will send your paperwork.`
  if (a.offer) return a.offer.answer === 'yes' ? 'You said yes to the offer.' : a.offer.answer === 'no' ? 'You said no to the offer.' : 'You have an offer. Read it and answer below.'
  if (a.stage === 'trial' && a.trial) return a.trial.answer === 'yes' ? 'Your paid trial shift is booked.' : a.trial.answer === 'no' ? 'You said no to the trial shift.' : 'You have been offered a paid trial shift.'
  if (a.stage === 'interview' && a.interview) return a.interview.chosen ? 'Your interview is booked.' : 'You have been asked to an interview. Pick a time below.'
  return `${business} has your application. A person there reads every one and decides.`
}
export const timeWords = (naive: string) => new Date(naive.slice(0, 16) + ':00Z').toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
