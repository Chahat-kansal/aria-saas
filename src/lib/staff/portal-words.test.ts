/** TEAM-8 — the words file: nothing missing, no {name} lost, and what the server writes is put into the language. MUTATIONS (each red): drop one Hindi entry; lose a {n}; let `known` guess at a stranger's words. */
import { describe, expect, it } from 'vitest'
import { BLOCKS, known, LANGS, readLang, say, sayDay, type Phrase } from './portal-words'

const all = Object.entries(BLOCKS).flatMap(([b, words]) => Object.entries(words).map(([en, t]) => ({ b, en, t }))), names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
const SCRIPT = [/[\u4e00-\u9fff]/, /[\u0900-\u097f]/, /[a-zà-ỹđ]/i, /[\u0600-\u06ff]/, /[\u0900-\u097f]/]
describe('the staff app’s words', () => {
  it('every sentence has all five translations, in its own script, with every {name} kept', () => {
    for (const { b, en, t } of all) { expect(t, `${b}: ${en}`).toHaveLength(5); t.forEach((x, i) => { expect(x.trim(), `${b}: ${en} (${i})`).not.toBe(''); expect(names(x), `${b}: ${en} (${i})`).toEqual(names(en)); expect(x.replace(/\{\w+\}/g, ''), `${b}: ${en} (${i})`).toMatch(SCRIPT[i]) }) }
  })
  it('a sentence in two blocks says the same in both', () => { const seen = new Map<string, string>(); for (const { en, t } of all) { expect(seen.get(en) ?? t.join('|'), en).toBe(t.join('|')); seen.set(en, t.join('|')) } })
  it('nothing about allergens or diets is ever put into another language here', () => { for (const { en } of all) if (/allerg|dietary|gluten|nut-free|vegan|halal/i.test(en)) expect(en).toMatch(/^This page does not show allergens/) })
  it('fills in the names, and English is the sentence itself', () => { expect(say('en', '{n} new', { n: 3 })).toBe('3 new'); expect(say('hi', '{n} new', { n: 3 })).toBe('3 नए') })
  it('puts a server’s sentence into the language, and leaves a stranger’s words alone', () => {
    expect(known('vi', 'That did not save. Please try again.')).toBe('Chưa lưu được. Vui lòng thử lại.'); expect(known('zh', 'Bring the red folder on Mon 4 Jan')).toMatch(/^Bring the red folder on 1月4日/); expect(known('ar', 'Ask Sam about it')).toBe('Ask Sam about it'); expect(known('en', 'Mon 4 Jan')).toBe('Mon 4 Jan')
  })
  it('puts a roster notice, a leave answer and a wage sentence into the language, dates and all', () => {
    const roster = known('hi', 'Your roster changed. Mon 4 Jan moved from 09:00–17:00 to 09:45–17:00. You are no longer on: Tue 5 Jan 09:00–17:00.')
    expect(roster).not.toMatch(/[A-Za-z]{3}/); expect(roster).toContain('09:45–17:00'); expect(roster).toContain('4 ')
    expect(known('vi', 'Your annual leave for Mon 4 Jan to Fri 8 Jan was approved.')).toContain('phép năm'); expect(known('ar', 'Paid to you. $40.00 has come off your pay, $60.00 still to come off')).toMatch(/\$40\.00.*\$60\.00/)
    expect(known('zh', 'Your manager changed your hours on Mon 4 Jan: finish 14:06 to 13:21, break 30 to 0 minutes. They said: “Seen on the door” Not right? Say so under Hours.')).toMatch(/Seen on the door/)
    expect(known('ne', "Hope can't do Sat 26 Dec 09:00–17:00 and is offering it. Tap if you can take it.")).toContain('Hope')
  })
  it('dates are the venue’s own date in each language', () => { expect(LANGS.map(l => sayDay(l.code, '2027-01-04T23:30:00', { day: 'numeric' }).replace(/\D/g, ''))).toEqual(LANGS.map(() => '4')) })
  it('an unknown setting is English', () => { expect(['hi', 'fr', null, undefined].map(readLang)).toEqual(['hi', 'en', 'en', 'en']); expect(say('ar', 'not a phrase' as Phrase)).toBe('not a phrase') })
})
