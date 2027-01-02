/** MS-BRAND — the shop's own logo and name. MUTATION CHECKS: docs/aria/RUN-MS-BRAND.md. */
import { readFileSync } from 'fs'
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, user: 'owner' as string | null, up: [] as Array<{ path: string; bytes: Buffer; type: string }>, refuse: false, sms: [] as string[], mail: [] as Array<{ subject: string; html: string; from_name?: string }> }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.from(t), auth: { getUser: async () => ({ data: { user: h.user ? { id: h.user } : null }, error: null }) } }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), storage: { from: () => ({
  upload: async (path: string, bytes: Buffer, o: { contentType: string }) => { if (h.refuse) return { error: { message: 'no bucket' } }; h.up.push({ path, bytes, type: o.contentType }); return { error: null } },
  getPublicUrl: (path: string) => ({ data: { publicUrl: 'https://files.test/pos-images/' + path } }),
}) } } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: true, retryAfter: 0 }), clientIp: () => '1.1.1.1', tooManyRequests: () => new Response(null, { status: 429 }) }))
vi.mock('@/lib/security/turnstile', () => ({ requireTurnstile: async () => null }))
vi.mock('@/lib/external-apis', () => ({ sendSMS: async (_t: string, m: string) => { h.sms.push(m); return true }, sendEmail: async (m: { subject: string; html: string }) => { h.mail.push(m); return true } }))
import { DELETE, GET, POST } from '@/app/api/settings/business/logo/route'
import { POST as AUTH } from '@/app/api/loyalty/auth/route'
import { GET as PROGRAM } from '@/app/api/loyalty/branding/route'
import { customerPageMetadata } from '@/lib/public/metadata'
import { emailLogo, receiptLogo, rewardsName, senderName, shopName } from './brand'
import { customerManifest } from './customer-manifest'
import { clampCrop, firstCrop, place, readEdges } from './crop'
import { receiptBytes } from '@/lib/pos/escpos'
import { thermalReceipt } from '@/lib/pos/thermal-receipt'
import { fitInk, rasterBytes, toInk } from './ink'

type Row = Record<string, unknown>
const rows = (t: string) => h.db.tables[t] as Row[]
const BID = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', IDENT = '33333333-3333-4333-8333-333333333333'
const svg = (body: string, w = 400, hh = 400) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hh}">${body}</svg>`))
const ask = (bytes: Buffer | null, type = 'image/png') => { const f = new FormData(); if (bytes) f.append('file', new Blob([new Uint8Array(bytes)], { type }), 'logo'); return new Request('http://t/api', { method: 'POST', body: f }) }
const shop = () => rows('businesses').find(b => b.id === BID)!

beforeEach(() => {
  h.user = 'owner'; h.up = []; h.refuse = false; h.sms = []; h.mail = []
  h.db = schemaDb({
    businesses: [{ id: BID, user_id: 'owner', name: 'Corner Store', slug: 'corner', is_active: true, logo_url: null, loyalty_program_name: 'Aria Rewards', created_at: '2026-01-01T00:00:00Z' }, { id: OTHER, user_id: 'someone', name: 'Next Door', slug: 'next', is_active: true, logo_url: 'https://x/theirs.png', loyalty_program_name: null, created_at: '2026-01-01T00:00:00Z' }],
    user_active_business: [], pos_users: [{ id: OTHER, business_id: BID, user_id: 'manager', auth_user_id: null, role: 'manager', is_active: true }], pos_settings: [], pos_customers: [], loyalty_identity: [],
  })
})

describe('adding and removing the logo', () => {
  it('stores a small square and a black and white copy beside it, on this business only', async () => {
    const big = await svg('<rect width="400" height="400" fill="#fff"/><rect x="60" y="150" width="280" height="100" fill="#7FB897"/>').resize(1024, 1024).png().toBuffer()
    const r = await POST(ask(big))
    expect(r.status).toBe(200)
    expect(h.up).toHaveLength(2)
    const [square, paper] = h.up, m = await sharp(square.bytes).metadata(), p = await sharp(paper.bytes).metadata()
    expect([m.format, m.width, m.height]).toEqual(['png', 512, 512]); expect(square.bytes.byteLength).toBeLessThan(150 * 1024)
    expect(square.path).toMatch(new RegExp('^business-logos/' + BID + '/'))
    expect(paper.path).toBe(square.path.replace('.png', '-receipt.png'))
    expect(receiptLogo(shop().logo_url as string)).toBe('https://files.test/pos-images/' + paper.path) // the name every receipt works out is the file that was stored
    // Trimmed to the mark, and only black and white.
    expect(p.width).toBe(360); expect(p.height).toBeGreaterThan(100); expect(p.height).toBeLessThan(160)
    const dots = await sharp(paper.bytes).greyscale().raw().toBuffer()
    expect(new Set(dots)).toEqual(new Set([0])) // the pale green bar is solid ink
    expect(rows('businesses').find(b => b.id === OTHER)!.logo_url).toBe('https://x/theirs.png')
  })
  it('takes it off', async () => {
    shop().logo_url = 'https://x/y.png'
    expect((await DELETE(new Request('http://t'))).status).toBe(200)
    expect(shop().logo_url).toBeNull()
  })
  it('is the owner’s alone: a till user can see it and not change it', async () => {
    h.user = 'manager'
    rows('user_active_business').push({ user_id: 'manager', business_id: BID })
    expect(await (await GET(new Request('http://t'))).json()).toMatchObject({ name: 'Corner Store', can_edit: false })
    expect((await POST(ask(await svg('<circle cx="200" cy="200" r="90"/>').png().toBuffer()))).status).toBe(403)
    expect((await DELETE(new Request('http://t'))).status).toBe(403)
    h.user = null
    expect((await DELETE(new Request('http://t'))).status).toBe(401)
    expect(h.up).toEqual([])
  })
  it('a pointer at someone else’s shop changes nothing there', async () => {
    rows('user_active_business').push({ user_id: 'owner', business_id: OTHER })
    await DELETE(new Request('http://t'))
    expect(rows('businesses').find(b => b.id === OTHER)!.logo_url).toBe('https://x/theirs.png')
  })
  it('says so when the file is not a picture, or could not be stored, and keeps the old one', async () => {
    shop().logo_url = 'https://x/old.png'
    expect((await POST(ask(null))).status).toBe(400)
    expect((await POST(ask(Buffer.from('<svg onload="x()"/>')))).status).toBe(400) // named a PNG, and is not one
    h.refuse = true
    expect((await POST(ask(await svg('<circle cx="200" cy="200" r="90"/>').png().toBuffer()))).status).toBe(500)
    expect(shop().logo_url).toBe('https://x/old.png')
  })
})

describe('the square it sits in', () => {
  const edges = async (body: string, w = 200, hh = 200) => { const r = await svg(body, w, hh).ensureAlpha().raw().toBuffer(); return readEdges(r, w, hh) }
  it('a filled square goes to the edges; a wide or see-through one is set in so a circle cuts nothing', async () => {
    const tile = firstCrop(200, 200, await edges('<rect width="200" height="200" fill="#2D5240"/><circle cx="100" cy="100" r="30" fill="#fff"/>'))
    expect(tile).toMatchObject({ zoom: 1, background: '#2d5240' })
    for (const [w, hh] of [[300, 60], [60, 300], [200, 200]]) {
      const c = firstCrop(w, hh, await edges(`<rect x="2" y="2" width="${w - 4}" height="${hh - 4}" fill="#123"/>`, w, hh)), p = place(c, w, hh, 1000)
      expect(c.background).toBe('#ffffff')
      expect(Math.hypot(p.w / 2, p.h / 2)).toBeLessThanOrEqual(500) // every corner is inside the circle
    }
  })
  it('a white logo with nothing behind it is put on black', async () => { expect(firstCrop(200, 200, await edges('<circle cx="100" cy="100" r="50" fill="#fff"/>')).background).toBe('#0a0a0a') })
  it('can not be dragged out of the square', () => { expect(clampCrop({ zoom: 99, x: 50, y: -50, background: '#fff' })).toMatchObject({ zoom: 4, x: 2, y: -2 }) })
})

describe('one colour, for a printer', () => {
  const ink = async (body: string) => toInk(await svg(body, 100, 100).ensureAlpha().raw().toBuffer(), 100, 100)
  it('white words on a coloured tile print as words, not as a block', async () => {
    const i = (await ink('<rect width="100" height="100" fill="#2D5240"/><rect x="20" y="40" width="60" height="10" fill="#fff"/>'))!
    expect([i.width, i.height]).toEqual([60, 10])
  })
  it('one flat colour has nothing to print', async () => { expect(await ink('<rect width="100" height="100" fill="#2D5240"/>')).toBeNull() })
  it('packs eight dots to a byte, padded at the end of a row', () => {
    const i = { width: 10, height: 2, dots: new Uint8Array([1, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]) }
    expect(rasterBytes(i)).toEqual([0x1d, 0x76, 0x30, 0, 2, 0, 2, 0, 0x81, 0x80, 0x00, 0x40])
    expect(fitInk(i, 5, 5)).toMatchObject({ width: 5, height: 1 })
  })
})

describe('the shop’s name where ours stood', () => {
  it('never ours, and never a second address', () => {
    expect([shopName('AriaPOS', 'Aria POS', null, 'Corner Store'), shopName('AriaPOS'), shopName('Aria’s Café')]).toEqual(['Corner Store', '', 'Aria’s Café'])
    expect(senderName('Bread, "Butter" <x@y.z>\r\nBcc: a', 'Your order')).toBe('"Bread, Butter x@y.zBcc: a"')
    expect(senderName('', 'Your order')).toBe('"Your order"')
    expect(emailLogo(null)).toBe(''); expect(emailLogo('/cx/' + 'a.png')).toContain('src="https://'); expect(emailLogo('javascript:x')).toBe('')
  })
  it('the loyalty name: the owner’s, else the till’s, else the shop’s own', () => {
    expect([rewardsName({ name: 'Corner Store', loyalty_program_name: 'Aria Rewards' }), rewardsName({ name: 'Corner Store' }, 'Rewards'), rewardsName({ name: 'Corner Store' }, 'Corner Club'), rewardsName({ name: 'Corner Store', loyalty_program_name: 'Bean Team' }, 'Corner Club'), rewardsName({ name: 'Local Rewards' }), rewardsName(null)])
      .toEqual(['Corner Store Rewards', 'Corner Store Rewards', 'Corner Club', 'Bean Team', 'Local Rewards', 'Rewards'])
  })
  it('the owner sees an empty box and what customers read now, not our name as if chosen', async () => {
    expect(await (await PROGRAM(new Request('http://t'))).json()).toMatchObject({ branding: { loyalty_program_name: '' }, shown_as: 'Corner Store Rewards' })
  })
  const code = (body: object) => AUTH(new Request('http://t', { method: 'POST', body: JSON.stringify({ action: 'send-code', ...body }) }))
  it('the sign-in code comes from the shop, by text and by email, and only the name changed', async () => {
    await code({ phone: '0412 345 678', business_id: BID })
    expect(h.sms[0]).toMatch(/^Your Corner Store Rewards code is \d{6}\. Expires in 10 minutes\.$/)
    await code({ email: 'a@b.test', business_id: 'corner' })
    expect(h.mail[0]).toMatchObject({ subject: 'Your Corner Store Rewards code', from_name: 'Corner Store Rewards' })
    expect(h.mail[0].html).toContain('Corner Store Rewards</h2>'); expect(h.mail[0].html).not.toMatch(/aria/i)
  })
  it('on the page for every shop: the one shop they belong to, else that page’s own name', async () => {
    rows('loyalty_identity').push({ id: IDENT, phone: '+61412345678' })
    rows('pos_customers').push({ id: 'c1', business_id: BID, loyalty_identity_id: IDENT, deleted_at: null })
    await code({ phone: '0412345678' })
    expect(h.sms[0]).toContain('Your Corner Store Rewards code')
    rows('pos_customers').push({ id: 'c2', business_id: OTHER, loyalty_identity_id: IDENT, deleted_at: null })
    await code({ phone: '0412345678' })
    expect(h.sms[1]).toContain('Your Aria Rewards code')
  })
  it('a shared link with no logo shows the shop’s name, not our advert', () => {
    const img = (o: object) => (customerPageMetadata({ title: 't', description: 'd', ...o }).openGraph as { images: Array<{ url: string }> }).images[0].url
    expect(img({ image: null, shop: 'corner' })).toMatch(/\/api\/public\/share-card\/corner$/)
    expect(img({ image: 'https://x/l.png', shop: 'corner' })).toBe('https://x/l.png')
  })
  it('kept on a phone, the customer app is the shop’s: its name, its icon, its address', () => {
    expect(customerManifest({ name: 'Corner Store', slug: 'corner', logo: 'https://x/l.png' })).toMatchObject({ id: '/corner', name: 'Corner Store', short_name: 'Corner Store', start_url: '/corner', icons: [{ src: 'https://x/l.png' }] })
    expect(customerManifest({ name: 'Corner Store', slug: 'corner', logo: null }).icons[0].src).toBe('/api/public/share-card/corner?as=icon')
  })
  it('the thermal receipt carries the shop’s name and logo; a Star, which would garble the picture, gets the name', () => {
    const r = thermalReceipt({ id: 's1', sale_number: 'A1', total_amount: 5, cartSnapshot: [] }, { name: 'Corner Store', abn: null, gst_registered: null, logo: 'https://x/business-logos/' + BID + '/a.png' }, 'AriaPOS')
    expect(r).toMatchObject({ businessName: 'Corner Store', logoUrl: 'https://x/business-logos/' + BID + '/a-receipt.png' })
    expect(thermalReceipt({ id: 's1', total_amount: 5, cartSnapshot: [] }, null, 'AriaPOS').businessName).toBe('')
    const dots = rasterBytes({ width: 8, height: 1, dots: new Uint8Array(8).fill(1) }), has = (b: Uint8Array) => Buffer.from(b).includes(Buffer.from(dots))
    expect([has(receiptBytes(r, 'epson', 80, dots)), has(receiptBytes(r, 'star', 80, dots)), has(receiptBytes(r, 'epson', 80))]).toEqual([true, false, false])
  })
  it('no page or message a customer gets goes back to our name', () => {
    const read = (f: string) => readFileSync(f, 'utf8')
    expect(read('src/app/pos/display/page.tsx')).not.toMatch(/AriaPOS|ARIA POS|>Aria<|Aria is saying|LogoMark/)
    expect(read('src/components/customer-display/SaleCelebration.tsx')).not.toContain('>Aria<')
    expect(read('src/components/pos/Receipt.tsx')).not.toContain('AriaPOS')
    for (const f of ['src/lib/notify-ready.ts', 'src/app/api/pos/online-orders/[id]/route.ts', 'src/app/api/pos/kds/tickets/[id]/route.ts', 'src/app/api/pos/sales/[id]/reprint/route.ts']) expect(read(f), f).not.toMatch(/from: ['`]Aria/)
  })
})
