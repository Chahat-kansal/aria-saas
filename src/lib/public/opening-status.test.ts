import { describe, expect, it } from 'vitest'
import { openingStatus } from './opening-status'
import { publicOrigin } from './site-url'
import { customerPageMetadata } from './metadata'

// Sip's real hours on 23 Dec 2026: Mon–Wed 9–5, Thu–Sun closed.
const rows = [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, is_closed: ![1, 2, 3].includes(d), open_time: [1, 2, 3].includes(d) ? '09:00:00' : null, close_time: [1, 2, 3].includes(d) ? '17:00:00' : null }))
const at = (iso: string) => openingStatus(rows, 'Australia/Melbourne', new Date(iso))

describe('openingStatus', () => {
  it('open, before opening, after closing, closed day', () => {
    expect(at('2026-12-22T23:00:00Z')).toMatchObject({ state: 'open', label: 'Open until 5:00 pm' }) // Wed 10 am
    expect(at('2026-12-22T21:00:00Z')).toMatchObject({ state: 'closed', label: 'Closed now, opens 9:00 am' }) // Wed 8 am
    expect(at('2026-12-23T07:00:00Z')).toMatchObject({ state: 'closed', label: 'Closed now, opens Monday 9:00 am' }) // Wed 6 pm
    expect(at('2026-12-24T00:00:00Z')).toMatchObject({ state: 'closed', label: 'Closed today, opens Monday 9:00 am' }) // Thu
    expect(at('2026-12-27T00:00:00Z').label).toBe('Closed today, opens tomorrow 9:00 am') // Sun
  })
  it('uses the venue zone, not the server zone', () =>
    expect(openingStatus(rows, 'Australia/Perth', new Date('2026-12-23T00:30:00Z')).label).toBe('Closed now, opens 9:00 am')) // Wed 8:30 in Perth, 11:30 in Melbourne
  it('says nothing when hours were never set', () => {
    expect(openingStatus([], null)).toMatchObject({ state: 'unknown', label: '' })
    expect(openingStatus([{ day_of_week: 1, open_time: null, close_time: null, is_closed: false }], null).state).toBe('unknown')
  })
})

it('hands out the www address only', () => {
  expect(publicOrigin('https://ariaos.site/')).toBe('https://www.ariaos.site')
  expect(publicOrigin('')).toBe('https://www.ariaos.site')
  expect(publicOrigin('https://preview.vercel.app/')).toBe('https://preview.vercel.app')
})

it('names a customer page after the venue and never previews as an Aria advert', () => {
  const m = customerPageMetadata({ title: 'Sip Café menu', description: 'd', path: '/menu/sip', image: 'https://x/logo.png' })
  expect(JSON.stringify(m)).not.toMatch(/Aria POS|Square sells/)
  expect(customerPageMetadata({ title: 't', description: 'd', image: '/cx/sip-logo.png' }).openGraph).toMatchObject({ images: [{ url: 'https://www.ariaos.site/cx/sip-logo.png' }] })
  expect(m.openGraph).toMatchObject({ title: 'Sip Café menu', url: 'https://www.ariaos.site/menu/sip', images: [{ url: 'https://x/logo.png' }] })
})
