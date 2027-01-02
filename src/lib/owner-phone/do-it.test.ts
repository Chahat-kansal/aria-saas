import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ANDROID, compare, findSetting, NOTES, OS, PAGES, pageOf, patchDay, phoneName, size, upFor } from './about'
import { day, describe as words, goAhead, jsonIn, PAGE_WORDS, parse, planPrompt, readPlan, readStep, reaches, searchLink, type Step } from './do-it'
import { digits, match, whatsapp } from './phone-tools'

const one = (t: string) => parse(t)?.steps[0]
describe('ARIA-PHONE-7 · what the phone understands by itself', () => {
  it('alarms and timers', () => {
    expect(one('Set an alarm for 5:30 pm')).toMatchObject({ do: 'alarm', hour: 17, minute: 30 })
    expect(one('wake me up at 6')).toMatchObject({ hour: 6, minute: 0 })
    expect(one('alarm at 12 am')).toMatchObject({ hour: 0 })
    expect(one('set a timer for 20 minutes')).toMatchObject({ do: 'timer', seconds: 1200 })
    expect(one('Hey Aria, start a ten minute timer for the pies')).toMatchObject({ seconds: 600, label: 'the pies' })
    expect(one('timer for half an hour')).toMatchObject({ seconds: 1800 })
    expect(one('set an alarm for 25:00')).toBeUndefined(); expect(one('set an alarm for 14 pm')).toBeUndefined()
  })
  it('switches and levels say what they did', () => {
    expect(one('turn on the torch')).toEqual({ do: 'switch', what: 'torch', on: true }); expect(one('turn dark mode off')).toEqual({ do: 'switch', what: 'dark', on: false })
    expect(one('turn on light mode')).toEqual({ do: 'switch', what: 'dark', on: false }); expect(one('set brightness to 40%')).toEqual({ do: 'level', what: 'bright', value: 40 }); expect(one('volume 400')).toBeUndefined()
  })
  it('a name and a message keep their capitals', () => {
    expect(one('text Priya saying can you come in at 7 and bring the keys')).toEqual({ do: 'text', to: 'Priya', message: 'Can you come in at 7 and bring the keys', via: 'sms' })
    expect(one('whatsapp Sam: running late')).toMatchObject({ to: 'Sam', via: 'whatsapp' }); expect(one('call Bidfood')).toEqual({ do: 'call', to: 'Bidfood' })
    expect(one('navigate to 12 Smith St')).toEqual({ do: 'navigate', to: '12 Smith St' }); expect(one('open wifi settings')).toEqual({ do: 'setting', page: 'wifi' })
  })
  it('what it does not fully understand is not guessed', () => {
    for (const t of ['book a flight to Sydney on Friday', 'set an alarm for 6 and text Priya', 'how were sales yesterday', 'call about the quote', '']) expect(parse(t), t).toBeNull()
  })
})
describe('what a model writes is checked field by field', () => {
  it('a step that is not whole, or does not exist, is dropped', () => {
    expect(readStep({ do: 'pay', amount: 50 })).toBeNull(); expect(readStep({ do: 'text', to: 'Priya' })).toBeNull(); expect(readStep({ do: 'alarm', hour: 26 })).toBeNull(); expect(readStep({ do: 'alarm', hour: '' })).toBeNull()
    expect(readStep({ do: 'event', title: 'x', start: '2027-02-30T10:00' })).toBeNull(); expect(readStep({ do: 'errand', ask: 'x', kind: 'heist', people: 400 })).toMatchObject({ kind: 'other', people: 1 })
    expect(readPlan({ say: 'hi', steps: [{ do: 'pay' }] })).toBeNull(); expect(readPlan({ question: 'Which day?', steps: [] })?.question).toBe('Which day?')
  })
  it('there is no step that pays', () => { expect(planPrompt({ shop: 'a', place: '', now: '', canErrand: true })).not.toMatch(/"do":"(pay|buy|transfer|send)"/) })
  it('dates are real dates', () => { expect(day('2027-02-29')).toBe(''); expect(day('2028-02-29')).toBe('2028-02-29'); expect(day('tomorrow')).toBe('') })
  it('the object is found inside other words', () => { expect(jsonIn('Sure! {"a":"}{","b":{"c":1}} done')).toEqual({ a: '}{', b: { c: 1 } }); expect(jsonIn('{"a":')).toBeNull(); expect(jsonIn('no')).toBeNull() })
  it('what reaches somebody never goes by itself', () => {
    const text: Step = { do: 'text', to: 'Priya', message: 'hi', via: 'sms' }, alarm: Step = { do: 'alarm', hour: 6, minute: 0, label: '' }, open: Step = { do: 'open', app: 'x' }, call: Step = { do: 'call', to: 'x' }, errand = readStep({ do: 'errand', ask: 'x' })!, job: Step = { do: 'job', ask: 'x' }
    expect(goAhead([text])).toEqual([]); expect(goAhead([call])).toEqual([]); expect(goAhead([errand])).toEqual([]); expect(goAhead([job])).toEqual([]); expect(goAhead([alarm, text])).toEqual([0]); expect(goAhead([open])).toEqual([0]); expect(goAhead([open, alarm])).toEqual([1]); expect([text, call].every(reaches)).toBe(true)
  })
  it('each step reads as words', () => {
    expect(words(readStep({ do: 'errand', kind: 'flight', title: 'Flights to Sydney', ask: 'x', from: 'Melbourne', to: 'Sydney', date: '2027-01-08', people: 2 })!).sub).toBe('Melbourne to Sydney. Fri 8 Jan. 2 people')
    expect(words({ do: 'event', title: 'Dentist', start: '2027-01-08T09:30', end: '', where: '', notes: '' }).sub).toMatch(/^Fri,? 8 Jan, 9:30 am$/)
  })
  it('the way out is a filled-in search', () => {
    const f = searchLink(readStep({ do: 'errand', kind: 'flight', ask: 'x', from: 'Melbourne', to: 'Sydney', date: '2027-01-08' }) as never)
    expect(f.site).toBe('Google Flights'); expect(decodeURIComponent(f.url)).toContain('Flights from Melbourne to Sydney on 2027-01-08 one way')
  })
})
describe('the phone’s hands', () => {
  const apps = [{ label: 'Google Maps' }, { label: 'Maps' }, { label: 'Spotify' }, { label: 'Spotify Kids' }]
  it('finds the app that was meant', () => { expect(match(apps, 'maps')?.label).toBe('Maps'); expect(match(apps, 'spot')?.label).toBe('Spotify'); expect(match(apps, 'kids')?.label).toBe('Spotify Kids'); expect(match(apps, 'pay')).toBeNull(); expect(match(apps, '')).toBeNull() })
  it('a number is a number and a name is not', () => { expect(digits('0412 345 678')).toBe('0412345678'); expect(digits('Priya')).toBeNull(); expect(digits('Shop 7')).toBeNull() })
  it('WhatsApp gets a country or nothing', () => { expect(whatsapp('0412 345 678')).toBe('61412345678'); expect(whatsapp('+91 98765 43210')).toBe('919876543210'); expect(whatsapp('9876 5432')).toBeNull() })
})
describe('Settings', () => {
  it('the version on the phone is the newest one written up', () => { expect(NOTES[0].v).toBe(OS.version); expect(new Set(NOTES.map(n => n.v)).size).toBe(NOTES.length) })
  it('every Android page Settings offers is one the Android app will open', () => {
    const java = readFileSync(join(__dirname, '../../../android/app/src/main/java/site/ariaos/phone/PhoneSystem.java'), 'utf8')
    for (const [a] of Object.values(ANDROID).flat()) expect(java.includes('PAGES.put("' + a + '"') || java.includes('"' + a + '".equals(which)'), a).toBe(true)
  })
  it('every setting Aria can be asked for leads somewhere', () => { for (const [, p] of PAGE_WORDS) expect(pageOf(p), p).not.toBeNull(); expect(pageOf('nonsense')).toBeNull() })
  it('is found by the words people use', () => {
    expect(findSetting('wifi', true)[0]).toMatchObject({ page: 'network' }); expect(findSetting('software version', true).map(x => x.page)).not.toHaveLength(0); expect(findSetting('dark', false)[0].page).toBe('display'); expect(findSetting('errands', false)).toEqual([]); expect(findSetting('zzz', true)).toEqual([])
    for (const p of PAGES) expect(findSetting(p.label, true).some(x => x.page === p.id), p.label).toBe(true)
  })
  it('figures are said as a phone says them, and a missing one is not made up', () => {
    expect(size(256e9)).toBe('256 GB'); expect(size(7.6e9)).toBe('7.6 GB'); expect(size(undefined)).toBeNull(); expect(size(-1)).toBeNull(); expect(upFor(90 * 60000)).toBe('1 hour 30 min'); expect(upFor(undefined)).toBeNull(); expect(patchDay('2026-12-05')).toBe('5 Dec 2026'); expect(patchDay(undefined)).toBeNull()
    expect(phoneName({ maker: 'samsung', model: 'SM-S918B' })).toBe('Samsung SM-S918B'); expect(phoneName({ maker: 'Google', model: 'Google Pixel' })).toBe('Google Pixel'); expect(phoneName({})).toBeNull()
  })
  it('an unknown build is not called up to date', () => { expect(compare(null, 'a')).toBe('unknown'); expect(compare('a', null)).toBe('unknown'); expect(compare('a', 'a')).toBe('same'); expect(compare('a', 'b')).toBe('new') })
})
