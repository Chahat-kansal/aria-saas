/**
 * TEAM-8 — how a time of day is written in the staff app: one way in each language, everywhere. "8 am" and "4:06 pm" in English; the two halves of the day are also said in
 * Arabic; Chinese, Hindi, Vietnamese and Nepali use the 24-hour clock. Pure: a time is always the venue's own "08:00".
 */
import type { Lang } from './portal-words'

/** Arabic runs from the right, and a time put on its own in a left-to-right box turned round: finish before start. These two marks keep it whole and in order wherever it stands. */
const whole = (lang: Lang, s: string) => (lang === 'ar' ? `\u2067${s.replace(/[\u2067\u2069]/g, '')}\u2069` : s)
const HALF: Partial<Record<Lang, readonly [string, string, string, string]>> = { en: ['am', 'pm', 'a', 'p'], ar: ['ص', 'م', 'ص', 'م'] }
const read = (hhmm: string) => ({ h: Number(hhmm.slice(0, 2)) % 24, m: hhmm.slice(3, 5) })
/** "8 am", "4:06 pm". Anything that is not a time is given back as it came. */
export function sayClock(lang: Lang, hhmm: string): string {
  if (!/^\d{2}:\d{2}/.test(hhmm)) return hhmm
  const { h, m } = read(hhmm), half = HALF[lang]; if (!half) return `${String(h).padStart(2, '0')}:${m}`
  if (lang === 'en' && h === 0 && m === '00') return 'midnight'
  return whole(lang, `${h % 12 || 12}${lang === 'en' && m === '00' ? '' : ':' + m} ${half[h < 12 ? 0 : 1]}`)
}
/** The shortest clear form, for a day cell on a phone, where "4:06 pm" does not fit: "8a", "4:06p". The cell says the whole time to a screen reader. */
export function shortClock(lang: Lang, hhmm: string): string {
  const { h, m } = read(hhmm), half = HALF[lang]
  return half ? whole(lang, `${h % 12 || 12}${m === '00' ? '' : ':' + m}${half[h < 12 ? 2 : 3]}`) : sayClock(lang, hhmm)
}
/** Both ends in full: a start that borrows its am or pm from the finish is read wrongly at a glance. */
export const sayTimes = (lang: Lang, from: string, to: string) => whole(lang, `${sayClock(lang, from)}${lang === 'en' ? ' to ' : '–'}${sayClock(lang, to)}`)

const AT = '(?<![\\d:.])(?:[01]\\d|2[0-4]):[0-5]\\d(?![\\d:]| ?(?:am|pm|ص|م)(?![a-z\\u0600-\\u06ff]))', RANGE = new RegExp(`(${AT})\\s?[–-]\\s?(${AT})`, 'g'), ONE = new RegExp(AT, 'g')
/** What somebody typed stands in “quotes” and is never touched. */
const outside = (text: string, f: (s: string) => string) => text.split(/(“[^”]*”)/).map((s, i) => (i % 2 ? s : f(s))).join('')
/** The 24-hour times inside a sentence the server wrote, in the way of the language. */
export const timesIn = (lang: Lang, text: string) => outside(text, s => (lang === 'en' ? s.replace(new RegExp(`moved from (${AT}[–-]${AT}) to (${AT}[–-]${AT})`, 'g'), 'moved: now $2, was $1') : s).replace(RANGE, (_, a: string, b: string) => sayTimes(lang, a, b)).replace(ONE, a => sayClock(lang, a)))
/** The other way: "8 am to 4:06 pm" back to "08:00–16:06", so a sentence is matched the same whichever way its times were written. */
export const plainTimes = (text: string) => outside(text, s => s.replace(/[\u2067\u2069]/g, '')
  .replace(/(?<![\d:])(1[0-2]|[1-9])(?::([0-5]\d))? ?(am|pm|ص|م)(?![a-z\u0600-\u06ff])/g, (_, h: string, m: string | undefined, x: string) => `${String((Number(h) % 12) + (x === 'pm' || x === 'م' ? 12 : 0)).padStart(2, '0')}:${m ?? '00'}`)
  .replace(/\bmidnight(?= to \d)|(?<=\d (?:to|until) )midnight\b/g, '00:00')
  .replace(/(?<!(?:start|finish|from) |[–-])(\d{2}:\d{2}) to (\d{2}:\d{2})/g, '$1–$2'))
