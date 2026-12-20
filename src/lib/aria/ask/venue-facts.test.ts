import { describe, it, expect } from 'vitest'
import { venueFactsBlock, tradingHoursFact } from './context-facts'

// BRAIN-2B P2 — the main lane's calendar facts. The bench (npm run eval:ask, lane prompt) found the
// main lane telling every venue Sydney's date and time, and no holidays, BAS date or hours at all.
const HOURS = [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, open_time: '10:00', close_time: '22:00', is_closed: false }))

describe('venueFactsBlock', () => {
  it("Fremantle at 10:30 pm Sunday is still Sunday the 20th, Christmas in 5 days, and the shop is closed", () => {
    const t = venueFactsBlock({ timezone: 'Australia/Perth', state: 'WA', hours: HOURS, at: new Date('2026-12-20T14:30:00Z') })
    expect(t).toMatch(/Sunday 2026-12-20, 10:30 pm AWST/)
    expect(t).toMatch(/Christmas Day is in 5 days/)
    expect(t).toMatch(/WA's/)
    expect(t).toMatch(/CLOSED \(closed at 10:00 pm today\)/)
  })
  it("names the venue state's holidays: WA's King's Birthday in September, never VIC's Grand Final eve", () => {
    const t = venueFactsBlock({ timezone: 'Australia/Perth', state: 'WA', hours: [], at: new Date('2026-09-20T03:00:00Z') })
    expect(t).toMatch(/King's Birthday/)
    expect(t).not.toMatch(/Grand Final/)
  })
  it('carries the BAS quarter and its ATO due date', () => {
    const t = venueFactsBlock({ timezone: 'Australia/Melbourne', state: 'VIC', hours: [], at: new Date('2026-12-20T03:00:00Z') })
    expect(t).toMatch(/Q2 FY2027/)
    expect(t).toMatch(/28 February 2027 \(2027-02-28\), 70 days from today/)
  })
  it('no state saved → says the holidays are Victoria\'s', () => {
    expect(venueFactsBlock({ timezone: 'Australia/Melbourne', state: null, hours: [], at: new Date('2026-12-20T03:00:00Z') })).toMatch(/no state saved/)
  })
})

describe('tradingHoursFact', () => {
  it('unknown stays unknown; none saved says never guess', () => {
    expect(tradingHoursFact(null, 'Sunday', '12:00')).toMatch(/could not be read/)
    expect(tradingHoursFact([], 'Sunday', '12:00')).toMatch(/not set/)
  })
  it('open / before opening / after closing', () => {
    expect(tradingHoursFact(HOURS, 'Sunday', '11:00')).toMatch(/OPEN \(closes 10:00 pm today\)/)
    expect(tradingHoursFact(HOURS, 'Sunday', '09:00')).toMatch(/CLOSED \(opens 10:00 am today\)/)
    expect(tradingHoursFact(HOURS, 'Sunday', '22:00')).toMatch(/CLOSED \(closed at 10:00 pm today\)/)
  })
  it('a closed day is closed', () => {
    const rows = HOURS.map(h => (h.day_of_week === 0 ? { ...h, is_closed: true, open_time: null, close_time: null } : h))
    expect(tradingHoursFact(rows as never, 'Sunday', '11:00')).toMatch(/CLOSED all day/)
  })
})

// BRAIN-2B P4 — cost coverage, consent and money formatting the main lane is now told.
import { costCoverageLine, consentLine, aud } from './context-facts'
describe('BRAIN-2B P4 fact lines', () => {
  it('names the products with no cost and says their margin is unknown', () => {
    const t = costCoverageLine({ costed: 6, total: 10, missing: ['Yellow Tail Shiraz', 'Jameson 700ml'] })
    expect(t).toMatch(/6 of 10/)
    expect(t).toMatch(/NO cost recorded for: Yellow Tail Shiraz, Jameson 700ml and 2 more/)
    expect(t).toMatch(/UNKNOWN/)
    expect(costCoverageLine({ costed: 10, total: 10, missing: [] })).toMatch(/all costed/)
    expect(costCoverageLine(null)).toMatch(/unknown/)
  })
  it("states the constitution's consent caveat from the anchor counts; a failed count is unknown, never 0", () => {
    const ok = { queries: [{ name: 'customers_on_record', ran: true, anchors: [{ value: 12 }] }, { name: 'customers_consented', ran: true, anchors: [{ value: 8 }] }] }
    expect(consentLine(ok)).toMatch(/Only 8 of your 12 customers have consented to marketing/)
    expect(consentLine({ queries: [{ name: 'customers_on_record', ran: false, anchors: [] }] })).toMatch(/unknown/)
  })
  it('formats dollars the Australian way', () => {
    expect(aud(9260.5)).toBe('$9,260.50')
    expect(aud(0)).toBe('$0.00')
  })
})
