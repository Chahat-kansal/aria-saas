/**
 * TEAM-8 — the languages of the staff app, and how a sentence is put into one. This is the part every phone downloads: English and the rules. The words of another
 * language come as their own file when it is chosen (portal-words-load.ts) and are handed over with `addWords`. Written in portal-words.ts.
 */
import type { Phrase } from './portal-words'
import { plainTimes, sayClock, timesIn } from './clock-words'

export type Lang = 'en' | 'zh' | 'hi' | 'vi' | 'ar' | 'ne'
export const LANGS: ReadonlyArray<{ code: Lang; label: string; dir: 'ltr' | 'rtl'; locale: string; /** The same language in the chat's Translate. */ chat: string }> = [
  { code: 'en', label: 'English', dir: 'ltr', locale: 'en-AU', chat: 'en-AU' }, { code: 'zh', label: '简体中文', dir: 'ltr', locale: 'zh-CN', chat: 'zh' }, { code: 'hi', label: 'हिन्दी', dir: 'ltr', locale: 'hi-IN-u-nu-latn', chat: 'hi' },
  { code: 'vi', label: 'Tiếng Việt', dir: 'ltr', locale: 'vi-VN', chat: 'vi' }, { code: 'ar', label: 'العربية', dir: 'rtl', locale: 'ar-u-nu-latn', chat: 'ar' }, { code: 'ne', label: 'नेपाली', dir: 'ltr', locale: 'ne-NP-u-nu-latn', chat: 'ne' },
]
export const LANG_KEY = 'aria-staff-lang'
export const readLang = (raw: unknown): Lang => (LANGS.some(l => l.code === raw) ? raw as Lang : 'en')
export const langOf = (l: Lang) => LANGS.find(x => x.code === l)!

type Vars = Record<string, string | number>
const fill = (s: string, v?: Vars) => (v ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m)) : s)

/** English sentence → the sentence in the language. English itself has none: it is the key. */
export type Table = Readonly<Record<string, string>>
let shapes: Array<{ en: Phrase; match: RegExp; names: string[]; plain: number }> | null = null
const TABLES: Partial<Record<Lang, Table>> = {}
export const addWords = (lang: Lang, table: Table) => { TABLES[lang] = table; shapes = null }
export const hasWords = (lang: Lang) => lang === 'en' || !!TABLES[lang]

export const say = (lang: Lang, en: Phrase, v?: Vars): string => fill(TABLES[lang]?.[en] ?? en, v)

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// Nepali is spelled out here. Chrome carries no Nepali dates and quietly writes them in English ("Saturday 26 December"); a server does carry them, so only a phone showed it.
const NE_DAYS = ['आइत', 'सोम', 'मङ्गल', 'बुध', 'बिहि', 'शुक्र', 'शनि'], NE_MONTHS = ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर']
/** A date in the language, read from its UTC parts. */
function dateIn(lang: Lang, d: Date, o: Intl.DateTimeFormatOptions): string {
  if (lang !== 'ne') return d.toLocaleDateString(langOf(lang).locale, { ...o, timeZone: 'UTC' })
  const date = [o.year && String(d.getUTCFullYear()), o.month && NE_MONTHS[d.getUTCMonth()], o.day && String(d.getUTCDate())].filter(Boolean).join(' ')
  return [date, o.weekday && NE_DAYS[d.getUTCDay()] + (o.weekday === 'long' ? 'बार' : '')].filter(Boolean).join(', ')
}
/** A moment on this phone's own clock: the time if it was today, the day and time if not. */
export function sayAt(lang: Lang, iso: string, now = new Date()): string {
  const d = new Date(iso), two = (n: number) => String(n).padStart(2, '0'), t = sayClock(lang, `${two(d.getHours())}:${two(d.getMinutes())}`)
  return d.toDateString() === now.toDateString() ? t : `${dateIn(lang, new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12)), { weekday: 'short', day: 'numeric', month: 'short' })}, ${t}`
}
/** "Mon 4 Jan" inside a sentence, in the language. The weekday is not worked out again: only the names change. */
function dates(lang: Lang, s: string): string {
  const f = (o: Intl.DateTimeFormatOptions, d: Date) => dateIn(lang, d, o)
  // "Mon 4 Jan to Fri 8 Jan": the "to" between two dates is ours as well.
  s = s.replace(/\b((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat),? \d{1,2} [A-Z][a-z]{2}) to ((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat),? \d{1,2} [A-Z][a-z]{2})\b/g, (_, from: string, to: string) => say(lang, '{from} to {to}', { from, to }))
  return s.replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat),? (\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, (_, w: string, n: string, m: string) => `${f({ day: 'numeric', month: 'short' }, new Date(Date.UTC(2024, MONTHS.indexOf(m), Number(n))))} (${f({ weekday: 'short' }, new Date(Date.UTC(2023, 0, 1 + DAYS.indexOf(w))))})`)
}
/** One of our sentences, as written by the server with its {names} filled in. null = it is not one of ours. */
function whole(lang: Lang, text: string): string | null {
  const words = TABLES[lang]; if (!words) return null
  if (Object.prototype.hasOwnProperty.call(words, text)) return say(lang, text as Phrase)
  shapes ??= (Object.keys(words) as Phrase[]).filter(k => k.includes('{')).map(en => ({ en, names: [...en.matchAll(/\{(\w+)\}/g)].map(m => m[1]), plain: en.replace(/\{\w+\}/g, '').length, match: new RegExp('^' + en.split(/\{\w+\}/).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]+?)') + '$') }))
    // At least a few words of its own, or "{a}, {b}" would swallow anything. The most particular first.
    .filter(x => x.plain >= 8).sort((a, b) => b.plain - a.plain)
  // What fills a gap can be ours too ("annual leave"), but a single word with a capital is somebody's name.
  const inside = (v: string) => (/^[A-Z][^\s]*$/.test(v) ? v : ours(lang, v))
  for (const x of shapes) { const m = x.match.exec(text); if (m) return say(lang, x.en, Object.fromEntries(x.names.map((n, i) => [n, n === 'text' ? m[i + 1] : inside(m[i + 1])]))) }
  return null
}
/** A server's sentence, or several of them one after another, in the language where they are ours. Anything else is given back as it came. */
export function known(lang: Lang, given: string): string {
  if (!given) return given
  return timesIn(lang, lang === 'en' ? given : ours(lang, plainTimes(given)))
}
/** The same, with the times still as the server keeps them. */
function ours(lang: Lang, given: string): string {
  const text = given.replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat), (?=\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b)/g, '$1 ')   // "Mon, 21 Dec" is one date, not a list of two
  const parts = text.split(/(?<=[.?!”]) (?=[A-Z])/)
  if (parts.length > 1) { const each = parts.map(p => whole(lang, p)); if (each.every(p => p !== null)) return each.join(' ') }
  const one = whole(lang, text); if (one !== null) return one
  if (parts.length > 1) return parts.map(p => whole(lang, p) ?? dates(lang, p)).join(' ')
  const sets = text.split('; '); if (sets.length > 1) return sets.map(p => ours(lang, p)).join(lang === 'ar' ? '؛ ' : '; ')
  const list = text.split(', '); if (list.length > 1) return list.map(p => whole(lang, p) ?? dates(lang, p)).join(lang === 'ar' ? '، ' : ', ')
  return dates(lang, text)
}
/** The venue's own clock: only the date is read. */
export const sayDay = (lang: Lang, naive: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => dateIn(lang, new Date(naive.slice(0, 10) + 'T12:00:00Z'), o)
