import { test, expect } from './fixtures/auth'
import { createClient } from '@supabase/supabase-js'
import { SEEDED_TEST_BUSINESS_ID as B } from '../../e2e/helpers/test-business'

// BEAT-THEM-3 — the table shuffle, rain plan, learning markdown and shops like yours, signed in, on the real database and the real forecast.
// Only the seeded test business is touched, and everything added here is taken away again. No phone number and no email: nobody is messaged.
const URL = process.env.SUPABASE_URL ?? '', KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const SIX = '00000000-0000-4000-a000-0000000000a6', TWO = '00000000-0000-4000-a000-0000000000a2', KINDS = ['table_moves', 'markdown_learning', 'peer_sharing']
const D = new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10)

test.describe('Table shuffle, rain plan, markdown, shops like yours', () => {
  test.skip(!URL || !KEY, 'needs the seeded test business')
  const db = URL && KEY ? createClient(URL, KEY, { auth: { persistSession: false } }) : null!
  const done = async (q: PromiseLike<{ error: { message: string } | null }>) => { const { error } = await q; if (error) throw new Error(error.message) }
  const clear = async () => {
    await done(db.from('bookings').delete().eq('business_id', B).like('customer_name', 'E2E %'))
    await done(db.from('agent_settings').delete().eq('business_id', B).in('agent_type', KINDS))
    await done(db.from('booking_availability').delete().eq('business_id', B))
    await done(db.from('pos_tables').delete().eq('business_id', B).in('id', [SIX, TWO]))
    await done(db.from('businesses').update({ bookings_enabled: false, lat: null, lng: null }).eq('id', B))
  }
  test.beforeAll(async () => {
    await clear()
    await done(db.from('businesses').update({ bookings_enabled: true, booking_table_mode: 'auto', lat: -37.81, lng: 144.96 }).eq('id', B))
    await done(db.from('booking_availability').insert([0, 1, 2, 3, 4, 5, 6].map(d => ({ business_id: B, day_of_week: d, start_time: '12:00', end_time: '21:00', buffer_minutes: 15, is_available: true }))))
    await done(db.from('pos_tables').insert([{ id: SIX, name: 'E2E six', seats: 6 }, { id: TWO, name: 'E2E two', seats: 2 }].map(t => ({ ...t, business_id: B, status: 'available', element_type: 'table', is_guest_selectable: true }))))
  })
  test.afterAll(clear)

  test('a party the shop would have refused is booked, and the couple move', async ({ authedPage: page }) => {
    const book = (name: string, party_size: number) => page.request.post('/api/bookings/public', { data: { business_id: B, customer_name: name, booking_date: D, booking_time: '19:00', party_size } })
    const seated = async () => Object.fromEntries(((await db.from('bookings').select('customer_name, table_id').eq('business_id', B).neq('status', 'cancelled').like('customer_name', 'E2E %')).data ?? []).map(b => [b.customer_name, b.table_id]))
    expect((await book('E2E Bo', 2)).status(), 'the first couple').toBeLessThan(300)
    expect((await book('E2E Ann', 2)).status(), 'the second couple').toBeLessThan(300)
    expect(await seated()).toEqual({ 'E2E Bo': TWO, 'E2E Ann': SIX })
    await done(db.from('bookings').update({ status: 'cancelled' }).eq('business_id', B).eq('customer_name', 'E2E Bo'))
    expect((await book('E2E Six', 6)).status(), 'six are refused while the owner is asked first').toBe(409)

    await page.goto('/dashboard/bookings?tab=waitlist')
    await page.getByText('Somebody wants a time that is full').click()
    await page.getByText('Make room by itself').click()
    await expect(page.getByText('Aria now makes room by itself')).toBeVisible({ timeout: 20_000 })
    expect((await book('E2E Six', 6)).status(), 'six are booked').toBeLessThan(300)
    expect(await seated()).toEqual({ 'E2E Ann': TWO, 'E2E Six': SIX })
  })

  test('the rain plan reads the real forecast', async ({ authedPage: page }) => {
    const r = await page.request.get('/api/bookings/rain-plan'); expect(r.status()).toBe(200)
    expect((await r.json()).state).toBe('ok')
  })

  test('the lowest margin is kept', async ({ authedPage: page }) => {
    await page.goto('/pos/eod-markdown')
    await page.getByLabel(/Lowest margin/).fill('20')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await db.from('agent_settings').select('config').eq('business_id', B).eq('agent_type', 'markdown_learning').maybeSingle()).data?.config?.floor_pct, { timeout: 20_000 }).toBe(20)
  })

  test('a shop with no sales behind it has nothing to share, and stopping deletes what was kept', async ({ authedPage: page }) => {
    const doc = async () => (await db.from('agent_settings').select('config').eq('business_id', B).eq('agent_type', 'peer_sharing').maybeSingle()).data?.config
    await page.goto('/dashboard/compare')
    await expect(page.getByText('There is nothing to share yet.')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: 'Share and compare' })).toBeDisabled()
    // The press itself, without the screen's own guard: this shop has no figures, so none can be kept.
    expect((await page.request.post('/api/aria/similar/peers', { data: { on: true } })).status()).toBe(200)
    expect((await doc())?.on).toBe(true)
    await page.reload()
    await page.getByText('Stop sharing and delete').click()
    await expect(page.getByText('Share and compare')).toBeVisible({ timeout: 30_000 })
    expect(await doc()).toMatchObject({ on: false, figures: null })
  })
})
