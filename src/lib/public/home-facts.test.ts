/** MS-GROW 2 — M208: the shop's home page says only what is on file, and every present link still works. */
import { readFileSync } from 'fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
import { homeJsonLd, loadHomeFacts, shortName } from './home-facts'
import { domainSteps, readDomain } from './own-domain'

const B = 'b1', biz = { id: B, name: 'Sip', timezone: 'Australia/Melbourne', phone: '03 9000 0000', google_average_rating: 4.6, google_total_reviews: 120, google_reviews_last_synced: '2026-12-30T00:00:00Z' }, NOW = new Date('2027-01-07T23:30:00Z') // Friday 10:30 am
const review = (n: number, rating: number, comment: string | null, o = {}) => ({ business_id: B, rating, comment, reviewer_name: 'Jordan Blake', review_date: `2026-12-0${n}T00:00:00Z`, review_id: 'r' + n, ...o })
beforeEach(() => { h.db = schemaDb({
  businesses: [{ id: B, name: 'Sip', address: '1 High St', suburb: 'Kew', business_state: 'VIC', postcode: '3101', country: 'AU', lat: null, lng: null }],
  business_hours: [{ business_id: B, day_of_week: 5, open_time: '07:00:00', close_time: '15:00:00', is_closed: false }, { business_id: B, day_of_week: 0, open_time: null, close_time: null, is_closed: true }, { business_id: B, day_of_week: 2, open_time: null, close_time: null, is_closed: false }],
  community_posts: [{ business_id: B, body: 'x', status: 'published', is_story: false, published_at: '2026-12-01', media_urls: ['https://f/a.jpg', 'https://f/v.mp4', 'javascript:alert(1)'] }, { business_id: B, body: 'x', status: 'draft', media_urls: ['https://f/secret.jpg'] }, { business_id: 'other', body: 'x', status: 'published', media_urls: ['https://f/other.jpg'] }],
  google_reviews: [review(5, 1, 'Cold coffee'), review(4, 5, 'Lovely'), review(3, 4, null), review(6, 5, 'Theirs', { business_id: 'other' })],
}) })

describe('what the page says', () => {
  it('open now, from the shop’s own hours and clock; a blank day is left out, not guessed', async () => {
    const f = await loadHomeFacts(biz, NOW); expect(f.status).toEqual({ state: 'open', label: 'Open until 3:00 pm' }); expect(f.hours).toEqual([{ day: 5, name: 'Friday', text: '7:00 am to 3:00 pm' }, { day: 0, name: 'Sunday', text: 'Closed' }]); expect(f.today).toBe(5)
  })
  it('published photos of this shop only, and no video or odd address', async () => expect((await loadHomeFacts(biz, NOW)).photos).toEqual(['https://f/a.jpg']))
  it('the newest reviews with words, a bad one included, and only a first name', async () => {
    const f = await loadHomeFacts(biz, NOW); expect(f.reviews.map(r => r.text)).toEqual(['Cold coffee', 'Lovely']); expect(f.reviews[0]).toMatchObject({ name: 'Jordan B.', when: '05/12/2026' }); expect(f.rating).toEqual({ average: 4.6, count: 120, read: '30/12/2026' }); expect(shortName(null)).toBe('A customer')
  })
  it('nothing on file: nothing said, and no rating of 0', async () => {
    for (const t of ['business_hours', 'community_posts', 'google_reviews']) h.db.tables[t] = []; Object.assign(h.db.tables.businesses[0], { address: null, suburb: null, business_state: null, postcode: null })
    expect(await loadHomeFacts({ id: B, name: 'Sip', timezone: null, google_rating: 0 }, NOW)).toMatchObject({ status: { state: 'unknown', label: '' }, hours: [], address: '', mapsUrl: null, phone: null, photos: [], reviews: [], rating: null })
  })
  it('tells search engines the hours and address, and never marks up ratings', async () => {
    const f = await loadHomeFacts(biz, NOW), j = homeJsonLd(f, { food: true, menuUrl: 'https://x/sip/menu', bookUrl: null, address: { line1: '1 High St', suburb: 'Kew', state: 'VIC', postcode: '3101', country: 'AU', lat: null, lng: null } })
    expect(j).toMatchObject({ '@type': 'FoodEstablishment', telephone: '03 9000 0000', acceptsReservations: false, openingHoursSpecification: [{ dayOfWeek: 'Friday', opens: '07:00', closes: '15:00' }], address: { postalCode: '3101' } }); expect(JSON.stringify(j)).not.toMatch(/rating|review|geo/i)
  })
})
describe('the page itself', () => {
  const page = readFileSync('src/app/[slug]/page.tsx', 'utf8'), hub = readFileSync('src/app/[slug]/HubClient.tsx', 'utf8')
  it('never sends the owner’s own phone or email to it', () => expect(page).not.toMatch(/owner_phone|owner_name|\bemail\b/))
  it('every link the page had is still there', () => { for (const l of ["'/loyalty/' + biz.id", "'/' + biz.slug + '/gift'", "'/book/' + biz.bookingSlug", "'/community/' + biz.slug", 'biz.reviewUrl', 'biz.website', "'/' + b.slug + '/account'", "'/' + b.slug + '/onboarding'"]) expect(hub).toContain(l) })
})
describe('own web address', () => {
  it('takes it however it is typed, and refuses what is not one', () => {
    for (const t of ['https://www.SipCafe.com.au/menu?x=1', 'sipcafe.com.au', ' www.sipcafe.com.au. ']) expect(readDomain(t)).toBe('sipcafe.com.au'); for (const t of ['', 'sip', 'sip cafe.com', 'x.ariaos.site', 'javascript:alert(1)', '-a.com']) expect(readDomain(t), t).toBeNull()
  })
  it('the steps name the address and the page', () => expect(domainSteps('sipcafe.com.au', 'https://www.ariaos.site/sip').join(' ')).toMatch(/Forward sipcafe\.com\.au to https:\/\/www\.ariaos\.site\/sip .*www\.sipcafe\.com\.au/))
})
