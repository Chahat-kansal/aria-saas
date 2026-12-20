import { describe, it, expect } from 'vitest'
import {
  buildIcs, icsEscape, foldLine, smsHref, mailtoHref, normaliseAuMobile, lateStaffDraft,
  findLateStaff, shiftsFromHourBlocks, typicalSoFar, vsTypical,
} from './device-actions'

describe('ICS for the phone calendar (N4)', () => {
  const now = new Date('2026-12-21T01:00:00Z')
  it('builds a valid all-day VEVENT with CRLF line endings and escaped text', () => {
    const ics = buildIcs([{ uid: 'po-1', title: 'Delivery: Bidfood, Melbourne', date: '2026-12-23', description: 'a;b\nc' }], now)
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics).toContain('DTSTART;VALUE=DATE:20261223\r\n')
    expect(ics).toContain('DTEND;VALUE=DATE:20261224\r\n')
    expect(ics).toContain('SUMMARY:Delivery: Bidfood\\, Melbourne')
    expect(ics).toContain('DESCRIPTION:a\\;b\\nc')
    expect(ics).not.toContain('BEGIN:VALARM')
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
  })
  it('timed events get UTC stamps and a default 60-minute reminder', () => {
    const ics = buildIcs([{ uid: 'i', title: 'Interview', start: '2026-12-22T23:00:00Z', durationMin: 30 }], now)
    expect(ics).toContain('DTSTART:20261222T230000Z')
    expect(ics).toContain('DTEND:20261222T233000Z')
    expect(ics).toContain('TRIGGER:-PT60M')
  })
  it('folds long lines at 75 octets', () => {
    const line = 'DESCRIPTION:' + 'x'.repeat(200)
    const folded = foldLine(line)
    for (const part of folded.split('\r\n')) expect(Buffer.byteLength(part)).toBeLessThanOrEqual(75)
    expect(folded.replace(/\r\n /g, '')).toBe(line)
  })
  it('escape handles backslashes first', () => { expect(icsEscape('a\\,b')).toBe('a\\\\\\,b') })
})

describe('message drafts open the owner\'s own app — nothing is sent (N5)', () => {
  it('normalises AU mobiles and refuses junk', () => {
    expect(normaliseAuMobile('0412 345 678')).toBe('+61412345678')
    expect(normaliseAuMobile('61412345678')).toBe('+61412345678')
    expect(normaliseAuMobile('03 9999 0000')).toBeNull()
    expect(normaliseAuMobile(null)).toBeNull()
  })
  it('sms link carries the drafted body, encoded so & and # cannot break it', () => {
    const h = smsHref('+61412345678', 'Hi & thanks #1')
    expect(h).toBe('sms:+61412345678?&body=Hi%20%26%20thanks%20%231')
    expect(decodeURIComponent(h.split('body=')[1])).toBe('Hi & thanks #1')
  })
  it('mailto keeps the @ and encodes subject/body', () => {
    expect(mailtoHref('a@b.com', 'Order', 'x y')).toBe('mailto:a@b.com?subject=Order&body=x%20y')
  })
  it('the late-staff draft names the person, time and venue', () => {
    const d = lateStaffDraft('Maya', '9:00 am', 'Sip Café')
    expect(d).toContain('Maya'); expect(d).toContain('9:00 am'); expect(d).toContain('Sip Café')
  })
})

describe('who is late', () => {
  const now = new Date('2026-12-21T00:30:00Z')
  const shift = (id: string, start: string, end: string | null = null) => ({ staffMemberId: id, name: id, startIso: start, endIso: end })
  it('flags a started shift with no clock-in, past the grace period', () => {
    const r = findLateStaff([shift('a', '2026-12-21T00:00:00Z')], [], now)
    expect(r.map(x => x.staffMemberId)).toEqual(['a'])
    expect(r[0].minutesLate).toBe(30)
  })
  it('does not flag someone who clocked in, someone within grace, or an ended shift', () => {
    const r = findLateStaff([
      shift('in', '2026-12-21T00:00:00Z'), shift('grace', '2026-12-21T00:25:00Z'), shift('ended', '2026-12-20T22:00:00Z', '2026-12-21T00:00:00Z'),
    ], [{ staffMemberId: 'in', clockInIso: '2026-12-20T23:58:00Z' }], now)
    expect(r).toEqual([])
  })
  it('turns published hour blocks into one shift per person', () => {
    const toIso = (d: string, h: number) => `${d}T${String(h).padStart(2, '0')}:00:00Z`
    const s = shiftsFromHourBlocks([
      { day: '2026-12-21', hour: 9, staff_id: 'm', staff_name: 'Maya' }, { day: '2026-12-21', hour: 10, staff_id: 'm' },
      { day: '2026-12-22', hour: 9, staff_id: 'm' },
    ], '2026-12-21', toIso)
    expect(s).toEqual([{ staffMemberId: 'm', name: 'Maya', startIso: '2026-12-21T09:00:00Z', endIso: '2026-12-21T11:00:00Z' }])
  })
})

describe('takings vs typical (N3 tile) — never an invented baseline', () => {
  it('median of open prior days; closed days ignored', () => {
    expect(typicalSoFar([100, 300, 200, null])).toBe(200)
    expect(typicalSoFar([100, 300, 0, 200])).toBe(200)
    expect(typicalSoFar([100, 200, 300, 400])).toBe(250)
  })
  it('fewer than two usable days → null, and vsTypical stays null', () => {
    expect(typicalSoFar([150, null, 0, null])).toBeNull()
    expect(vsTypical(500, null)).toBeNull()
    expect(vsTypical(110, 100)).toBe(10)
  })
})
