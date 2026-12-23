/**
 * TEAM-3 — bring a team across from a spreadsheet (another rostering app's export, or your own list). Reads what it can, says what it
 * could not, and never takes a tax file number, a bank account or a login. Pure apart from the shared CSV reader.
 */
import { parseCSV } from '@/lib/integrations/csv-importer'

export interface NewPerson { first_name: string; last_name: string; position: string; employment_type: 'full_time' | 'part_time' | 'casual' | 'contractor'; personal_email: string | null; mobile: string | null; start_date: string | null; date_of_birth: string | null; pay_rate_cents: number | null }
export interface ImportRow { line: number; name: string; person: NewPerson | null; problem: string | null; notes: string[] }
export interface ImportPlan { rows: ImportRow[]; used: string[]; ignored: string[]; refused: string[] }
type Key = 'first' | 'last' | 'name' | 'email' | 'mobile' | 'position' | 'kind' | 'start' | 'dob' | 'rate'
const NAMES: Record<Key, string[]> = {
  first: ['firstname', 'givenname', 'first'], last: ['lastname', 'surname', 'familyname', 'last'], name: ['name', 'fullname', 'employee', 'employeename', 'displayname', 'staffmember'],
  email: ['email', 'emailaddress', 'personalemail', 'workemail'], mobile: ['mobile', 'phone', 'mobilenumber', 'phonenumber', 'mobilephone', 'contactnumber'], position: ['position', 'role', 'jobtitle', 'job', 'title'],
  kind: ['employmenttype', 'type', 'employment', 'basis', 'employmentbasis'], start: ['startdate', 'datestarted', 'hiredate', 'commencementdate', 'employmentstartdate'], dob: ['dateofbirth', 'dob', 'birthday', 'birthdate'],
  rate: ['payrate', 'hourlyrate', 'rate', 'baserate', 'weekdayrate', 'ordinaryrate', 'payrateweekday'],
}
/** Never read, and said so: a tax file number belongs on the ATO's own form, and bank details come from the person. */
const PRIVATE = /tfn|taxfile|bank|bsb|accountn|acct|passport|visa|medicare|licen[cs]en|medical|health|allerg|disab|gender|religion/
const key = (h: string) => h.toLowerCase().replace(/[^a-z]/g, '')
const KIND: Array<[RegExp, NewPerson['employment_type']]> = [[/^full/i, 'full_time'], [/^part/i, 'part_time'], [/^cas/i, 'casual'], [/^contract/i, 'contractor']]

/** Day first, the way Australia writes it. 13/25/2026 is refused rather than turned around. */
export function readDate(v: string): string | null {
  const t = v.trim(), iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t), au = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t), p = iso ? [iso[1], iso[2], iso[3]] : au ? [au[3], au[2], au[1]] : null
  if (!p) return null
  const ymd = `${p[0]}-${p[1].padStart(2, '0')}-${p[2].padStart(2, '0')}`, d = new Date(ymd + 'T12:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd ? ymd : null
}
const digits = (v: string | null) => (v ?? '').replace(/\D/g, '').replace(/^61/, '0')

export function planImport(csv: string, team: Array<{ name: string; email: string | null; mobile: string | null }>, today: string): ImportPlan {
  // Copied straight out of a spreadsheet, the columns are split by tabs.
  const top = csv.split('\n')[0] ?? '', text = top.includes('\t') && !top.includes(',') ? csv.split('\n').map(l => l.replace(/\r$/, '').split('\t').map(c => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n') : csv
  const { headers, rows } = parseCSV(text), at = new Map<Key, string>(), refused: string[] = []
  for (const h of headers) {
    const k = key(h)
    if (PRIVATE.test(k)) { refused.push(h); continue }
    for (const [f, names] of Object.entries(NAMES) as Array<[Key, string[]]>) if (names.includes(k) && !at.has(f)) { at.set(f, h); break }
  }
  const used = [...at.values()], known = team.map(p => ({ n: p.name.toLowerCase(), e: (p.email ?? '').toLowerCase(), m: digits(p.mobile) }))
  const out = rows.slice(0, 200).map((r, i): ImportRow => {
    const get = (f: Key) => { const h = at.get(f); return h ? String(r[h] ?? '').trim() : '' }, notes: string[] = [], whole = get('name'), comma = whole.includes(',')
    // "Ortiz, Sam" is how some exports write a name.
    const parts = comma ? whole.split(',').map(x => x.trim()).reverse() : whole.split(/\s+/), first = get('first') || parts[0] || '', last = get('last') || (comma ? parts[1] ?? '' : parts.slice(1).join(' ')), name = `${first} ${last}`.trim()
    const email = get('email').toLowerCase(), mobile = get('mobile'), kindText = get('kind'), kind = KIND.find(([re]) => re.test(kindText))?.[1], rateText = get('rate').replace(/[$,\s]/g, ''), rate = Number(rateText)
    const fail = (problem: string): ImportRow => ({ line: i + 2, name: name || `Line ${i + 2}`, person: null, problem, notes: [] })
    if (!first || !last) return fail('Needs a first and a last name.')
    const same = known.find(k => (email && k.e === email) || (digits(mobile).length >= 9 && k.m === digits(mobile)) || k.n === name.toLowerCase())
    if (same) return fail('Already on your team, so left as they are.')
    const date = (f: 'start' | 'dob', what: string) => { const v = get(f), d = v ? readDate(v) : null; if (v && !d) notes.push(`${what} “${v.slice(0, 20)}” could not be read, so it is left empty.`); return d }
    const start = date('start', 'Start date'); let dob = date('dob', 'Date of birth')
    if (dob && dob >= today) { notes.push('Date of birth is not in the past, so it is left empty.'); dob = null }
    if (kindText && !kind) notes.push(`“${kindText.slice(0, 30)}” is not a kind of employment Aria knows, so they go in as casual. Check it.`)
    else if (!kindText) notes.push('No employment type, so they go in as casual. Check it.')
    const okRate = rateText !== '' && Number.isFinite(rate) && rate >= 10 && rate <= 250
    if (rateText && !okRate) notes.push(`“${get('rate').slice(0, 20)}” does not look like an hourly rate, so it is left empty.`); else if (!rateText) notes.push('No pay rate. Costs stay unknown until you add one.')
    const okEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); if (email && !okEmail) notes.push('The email address could not be read, so it is left empty.')
    known.push({ n: name.toLowerCase(), e: email, m: digits(mobile) })
    return { line: i + 2, name, problem: null, notes, person: { first_name: first.slice(0, 80), last_name: last.slice(0, 80), position: get('position').slice(0, 80) || 'Team member', employment_type: kind ?? 'casual', personal_email: okEmail ? email : null, mobile: mobile.slice(0, 30) || null, start_date: start, date_of_birth: dob, pay_rate_cents: okRate ? Math.round(rate * 100) : null } }
  })
  return { rows: out, used, refused, ignored: headers.filter(h => h && !used.includes(h) && !refused.includes(h)) }
}
