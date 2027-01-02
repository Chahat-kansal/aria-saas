/**
 * V8 — booking by talking, on the website chat and the phone. PURE: what was said goes in, what is known so far and what to ask next comes out.
 * No model reads or writes any of it, so nothing can be booked that was not said: the whole booking is read back, and only a plain yes to that books it.
 */
import { addDaysYmd } from '@/lib/date-au'
import { formatAuTime } from '@/lib/trading-hours'
import { dateWords, list } from '@/lib/public/answers'

export interface Talk { date: string | null; time: string | null; party: number | null; name: string | null; phone: string | null; service: string | null; /** They asked for a table, so the list of services is not read to them. */ table?: boolean; /** Asked last, so a bare answer can be read. */ asked: Need | 'yes' | null; /** The deposit that was read out, in cents. */ deposit: number | null }
export type Need = 'service' | 'party' | 'date' | 'time' | 'name' | 'phone'
export interface Around { today: string; services: Array<{ id: string; name: string }>; /** The number a caller is ringing from. */ calling: string | null }
export const EMPTY: Talk = { date: null, time: null, party: null, name: null, phone: null, service: null, asked: null, deposit: null }

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 }, N = `\\d{1,2}|${Object.keys(NUM).join('|')}`, num = (s: string) => NUM[s.toLowerCase()] ?? Number(s)
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*'
const two = (n: number) => String(n).padStart(2, '0')
/** Wants a booking, and not to change or cancel one that is there. */
export const wantsBooking = (t: string): boolean => /\b(book|booking|reserve|reservation)\b|\b(table|spot|seats?)\b.{0,20}\b(for|free|available|tonight|today|tomorrow|left)\b|\b(any|have|got|get)\b.{0,15}\btables?\b/i.test(t) && !/\b(cancel|change|move|reschedule)\b|\bmy (booking|reservation)\b|\bfacebook|\bbook ?club|\b(a|the|this|that) book\b/i.test(t)
const real = (y: number, m: number, d: number) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? `${y}-${two(m)}-${two(d)}` : null }

export function readDate(t: string, today: string): string | null {
  const s = t.toLowerCase(), iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(s); if (iso) return real(+iso[1], +iso[2], +iso[3])
  // A day and month with no year is the next one to come.
  const next = (m: number, d: number) => { const y = +today.slice(0, 4), a = real(y, m, d); return a && a >= today ? a : real(y + 1, m, d) }
  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MON}\\b`).exec(s), md = new RegExp(`\\b${MON} (\\d{1,2})(?:st|nd|rd|th)?\\b(?! ?(?:am|pm|:))`).exec(s), sl = /\b(\d{1,2})\/(\d{1,2})(?:\/(?:20)?(\d{2}))?\b/.exec(s)
  if (dm) return next(MONTHS.indexOf(dm[2]) + 1, +dm[1]); if (md) return next(MONTHS.indexOf(md[1]) + 1, +md[2])
  if (sl) return sl[3] ? real(2000 + +sl[3], +sl[2], +sl[1]) : next(+sl[2], +sl[1])
  if (/\bday after tomorrow\b/.test(s)) return addDaysYmd(today, 2); if (/\btomorrow\b/.test(s)) return addDaysYmd(today, 1); if (/\b(today|tonight|this (morning|afternoon|evening))\b/.test(s)) return today
  const w = /\b(next )?(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\b/.exec(s)
  if (w) { const want = DAYS.findIndex(d => d.startsWith(w[2].slice(0, 3))), is = new Date(today + 'T12:00:00Z').getUTCDay(); return addDaysYmd(today, (want - is + 7) % 7 || (w[1] ? 7 : 0)) }
  const th = /\bthe (\d{1,2})(?:st|nd|rd|th)\b/.exec(s)
  if (th) { const y = +today.slice(0, 4), m = +today.slice(5, 7), a = real(y, m, +th[1]); return a && a >= today ? a : m === 12 ? real(y + 1, 1, +th[1]) : real(y, m + 1, +th[1]) }
  return null
}
/** With no am or pm it is taken as the afternoon or evening; the read-back says which. */
export function readTime(t: string, bare = false): string | null {
  const s = t.toLowerCase().replace(/\b([ap])\.? ?m\b\.?/g, '$1m'), at = (h: number, m: number, half?: string) => { if (h > 23 || m > 59 || (half && (h > 12 || !h))) return null; if (half === 'pm' && h < 12) h += 12; if (half === 'am' && h === 12) h = 0; if (!half && h > 0 && h < 12) h += 12; return `${two(h)}:${two(m)}` }
  if (/\b(midday|noon)\b/.test(s)) return '12:00'
  const q = new RegExp(`\\b(half past|quarter past|quarter to) (${N})\\b ?(am|pm)?`).exec(s); if (q) { const h = num(q[2]); return q[1] === 'quarter to' ? at(h === 1 ? 12 : h - 1, 45, q[3]) : at(h, q[1] === 'half past' ? 30 : 15, q[3]) }
  const c = /\b(\d{1,2})[:.](\d{2})\b ?(am|pm)?/.exec(s); if (c) return c[1].length === 2 && c[1][0] === '0' && !c[3] ? `${c[1]}:${c[2]}` : at(+c[1], +c[2], c[3])
  const h = new RegExp(`\\b(${N})(?: (thirty|fifteen|forty[- ]five|30|15|45))? ?(am|pm|o'?clock)\\b`).exec(s); if (h) return at(num(h[1]), h[2] ? ({ thirty: 30, fifteen: 15 } as Record<string, number>)[h[2]] ?? (/^\d/.test(h[2]) ? +h[2] : 45) : 0, h[3].startsWith('o') ? undefined : h[3])
  const a = new RegExp(`\\b(?:at|around|about) (${N})(?: (thirty|30))?\\b(?! (?:people|of us|guests|pax|adults))`).exec(s) ?? (bare ? new RegExp(`^\\W*(${N})(?: (thirty|30))?\\W*$`).exec(s) : null)
  return a ? at(num(a[1]), a[2] ? 30 : 0) : null
}
export function readParty(t: string, bare = false): number | null {
  const s = t.toLowerCase(); if (/\b(just|only) me\b|\bmyself\b/.test(s)) return 1
  const m = new RegExp(`\\b(${N}) (?:people|persons?|of us|guests?|pax|adults?|seats?)\\b`).exec(s) ?? new RegExp(`\\b(?:party|group|table|booking|reservation) (?:of|for) (${N})\\b(?! ?(?:am|pm|:|\\.\\d|o'?clock|st|nd|rd|th|/|minutes?|hours?))`).exec(s) ?? new RegExp(`\\bfor (${N})\\b(?! ?(?:am|pm|:|\\.\\d|o'?clock|st|nd|rd|th|/|minutes?|hours?|${MON}))`).exec(s) ?? (bare ? new RegExp(`^\\W*(?:there(?:'s| are| will be)? )?(${N})\\W*$`).exec(s) : null)
  const n = m ? num(m[1]) : 0; return n >= 1 && n <= 50 ? n : null
}
/** 2027-01-08 and 8-1-2027 are days, not phone numbers. */
const DATED = /\b20\d{2}-\d{1,2}-\d{1,2}\b|\b\d{1,2}-\d{1,2}-20\d{2}\b/g
export const readPhone = (t: string): string | null => { const m = /\+?\d(?:[\s()-]?\d){7,14}/.exec(t.replace(DATED, ' ')); return m ? m[0].replace(/[^\d+]/g, '') : null }
export function readName(t: string, bare = false): string | null {
  const m = /\b(?:my name(?:'s| is)|name is|name's|under(?: the name(?: of)?)?|i'?m|i am|this is|it'?s for) ([a-z][a-z'’-]*(?: [a-z][a-z'’-]*){0,2})/i.exec(t) ?? (bare ? /^\W*(?:it'?s |for |yes,? |sure,? )?([\p{L}][\p{L}'’-]*(?: [\p{L}][\p{L}'’-]*){0,3})[\s.!]*(?:,|$|\+?\d)/iu.exec(t) : null)
  const n = m?.[1].replace(/\s+(and|on|at|for|my|phone|number|please|thanks?|with)\b.*$/i, '').trim()
  return n && n.length <= 60 && !/^(yes|no|ok|okay|sure|hi|hello|what|when|how|looking|after|wondering|not|the|a|an|just|trying|calling|going|stop|cancel|never ?mind)\b/i.test(n) ? n.split(' ').map(w => (w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w)).join(' ') : null
}
/** A plain yes, with nothing added that could change it. */
export const isYes = (t: string): boolean => /^\W*(yes|yep|yeah|yup|ye|sure|correct|confirm(ed)?|that'?s (right|correct|fine|great)|sounds (good|great)|perfect|please do|go ahead|book it|ok(ay)?|absolutely|definitely)\b/i.test(t) && !/\b(but|no|not|don'?t|instead|change|actually|wait|except|make it|rather|if|\?)\b|\?/i.test(t)
export const isNo = (t: string): boolean => /^\W*(no|nope|nah|wait|hang on|not quite|actually|that'?s wrong)\b/i.test(t)
export const isStop = (t: string): boolean => /\b(never ?mind|forget it|stop|don'?t book|cancel( that| it)?$|leave it)\b/i.test(t)

/** Puts what was just said onto what is known. `changed` = something in it is new. */
export function hear(t: Talk, said: string, a: Around): { talk: Talk; changed: boolean } {
  const n = { ...t }, phone = readPhone(said), rest = phone ? said.replace(/\b20\d{2}-\d{1,2}-\d{1,2}\b|\+?\d(?:[\s()-]?\d){7,14}/g, x => (/^20\d{2}-\d{1,2}-\d{1,2}$/.test(x) ? x : ' ')) : said
  const date = readDate(rest, a.today), time = readTime(rest, t.asked === 'time'), party = readParty(rest, t.asked === 'party'), name = readName(rest, t.asked === 'name')
  if (date) n.date = date; if (time) n.time = time; if (party) n.party = party; if (name) n.name = name
  if (phone) n.phone = phone; else if (t.asked === 'phone' && a.calling && /\b(this|same|that|yes|yep|yeah|calling)\b/i.test(said)) n.phone = a.calling
  const s = a.services.find(x => said.toLowerCase().includes(x.name.toLowerCase())); if (s) n.service = s.id
  if (/\b(table|seats?|dinner|lunch|brunch)\b/i.test(said)) n.table = true
  return { talk: n, changed: (['date', 'time', 'party', 'name', 'phone', 'service'] as const).some(k => n[k] !== t[k]) }
}
export function needs(t: Talk, a: Around): Need | null {
  return a.services.length > 1 && !t.service && !t.table ? 'service' : !t.party ? 'party' : !t.date ? 'date' : !t.time ? 'time' : !t.name ? 'name' : !t.phone ? 'phone' : null
}
export function question(n: Need, a: Around): string {
  return { service: `What would you like to book: ${list(a.services.slice(0, 8).map(s => s.name))}?`, party: 'How many people?', date: 'What day would you like?', time: 'What time?', name: 'What name should I put it under?', phone: a.calling ? 'Is the number you are calling from the best one to reach you on? Say yes, or tell me another.' : 'What phone number can the shop reach you on?' }[n]
}
const shown = (p: string) => (/^04\d{8}$/.test(p) ? `${p.slice(0, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : p)
export function bookingWords(t: Talk, a: Around): string {
  const s = a.services.find(x => x.id === t.service)
  return `${s ? s.name : 'a table'} for ${t.party} on ${dateWords(t.date!)} at ${formatAuTime(t.time!)}`
}
export const readBack = (t: Talk, a: Around, deposit?: string): string => `To check: ${bookingWords(t, a)}. Name: ${t.name}. Phone: ${t.phone === a.calling ? 'the number you are calling from' : shown(t.phone!)}.${deposit ? ' ' + deposit : ''} Shall I book it? Say yes to book, or tell me what to change.`
