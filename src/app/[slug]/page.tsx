export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { LICENCE_COLUMNS, onOfferNow } from '@/lib/licence/online'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { customerPageMetadata } from '@/lib/public/metadata'
import { getCxSessionServer } from '@/lib/cx/get-cx-session'
import { resolveCxCustomer } from '@/lib/cx/resolve-cx-customer'
import { loadPublicOrdering } from '@/lib/ordering/public-ordering'
import { shownStatus } from '@/lib/products/availability'
import { loadActiveMenu, onMenu, type MenuItem } from '@/lib/ordering/app-menu'
import { loadApp } from '@/lib/cx/app-settings'
import { weekChallenges } from '@/lib/cx/shop-extras'
import { loadCard } from '@/lib/cx/visit-card-store'
import { isSoldOut } from '@/lib/products/availability'
import { getBusinessAddress } from '@/lib/business-address'
import { freeToday } from '@/lib/public/answers-store'
import { homeJsonLd, loadHomeFacts, type HomeBiz } from '@/lib/public/home-facts'
import { shopWords } from '@/lib/public/shop-words'
import type { SeasonSlide } from '@/components/cx/SeasonHero'
import { HubClient, type HubBusiness, type CxCustomer } from './HubClient'

// Top-level route names that must never be treated as a business slug.
const RESERVED = new Set([
  'dashboard', 'admin', 'api', 'auth', 'book', 'businesses', 'community', 'contact', 'about',
  'demo', 'kiosk', 'login', 'loyalty', 'menu', 'monitoring', 'onboarding', 'pickup-display',
  'pos', 'deliver', 'pricing', 'print', 'privacy', 'profile', 'quote', 'receipt', 'record', 'security', 'share',
  'signup', 'staff', 'terms', 'track', 'visa', 'vs', 'in-store', 'data-deletion', 'join', 'jobs',
  'forgot-password', 'goodbye', 'install-chat', 'sitemap.xml', 'robots.txt', 'favicon.ico',
])

/** The prep time the owner set for online orders; null when none is set (the page then makes no promise). */
async function venueReadyMinutes(businessId: string): Promise<number | null> {
  const { data, error: readErr } = await supabaseAdmin.from('pos_online_settings').select('prep_time_minutes').eq('business_id', businessId).maybeSingle()
  if (readErr) console.error('[hub] read failed:', readErr.message)
  return Number(data?.prep_time_minutes) > 0 ? Number(data?.prep_time_minutes) : null
}

/** Direct DB read — avoids an HTTP round-trip to own API */
async function fetchBizForMeta(slug: string) {
  const { data } = await supabaseAdmin.from('businesses')
    .select('name, slug, suburb, city, community_bio, logo_url, website, google_business_url')
    .eq('slug', slug).eq('is_active', true).maybeSingle()
  return data
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  if (RESERVED.has(slug)) return { title: 'Aria' }

  const biz = await fetchBizForMeta(slug)
  if (!biz) return { title: 'Aria' }

  const locality = (biz.suburb as string | null) ?? (biz.city as string | null) ?? ''
  const title = locality ? (biz.name as string) + ' — ' + locality : (biz.name as string)
  const bio = biz.community_bio as string | null
  const description = bio ? bio.slice(0, 160) : ('Visit ' + (biz.name as string) + (locality ? ' in ' + locality : '') + ' — order, book, and earn loyalty points online.')
  return customerPageMetadata({ title, description, path: '/' + ((biz.slug as string) ?? slug), image: biz.logo_url as string | null, shop: (biz.slug as string) ?? slug, siteName: biz.name as string })
}

export default async function CustomerHubPage({ params }: { params: { slug: string } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  if (!slug || RESERVED.has(slug)) notFound()

  let { data: biz } = await supabaseAdmin.from('businesses')
    .select('id, name, slug, city, suburb, community_bio, logo_url, community_verified, website, hub_visible_features, bookings_enabled, booking_link_slug, google_review_link, google_business_url, timezone, phone, industry, industry_subtype, community_cover_url, google_average_rating, google_rating, google_total_reviews, google_review_count, google_reviews_last_synced')
    .eq('slug', slug).eq('is_active', true).maybeSingle()
  if (!biz) {
    const { data: byName } = await supabaseAdmin.from('businesses')
      .select('id, name, slug, city, suburb, community_bio, logo_url, community_verified, website, hub_visible_features, bookings_enabled, booking_link_slug, google_review_link, google_business_url, timezone, phone, industry, industry_subtype, community_cover_url, google_average_rating, google_rating, google_total_reviews, google_review_count, google_reviews_last_synced')
      .ilike('name', slug).eq('is_active', true).maybeSingle()
    biz = byName
  }
  if (!biz) notFound()

  const features: string[] = Array.isArray(biz.hub_visible_features) ? biz.hub_visible_features as string[] : ['loyalty', 'booking', 'community', 'review', 'website']
  const reviewUrl = (biz.google_review_link as string | null) || (biz.google_business_url as string | null) || null

  type ProdRow = { id: string; name: string; price: number; image_url: string | null; description: string | null }
  type PostRow = { title: string | null; body: string | null; media_urls: string[] | null }

  const [productsRes, rewardRes, postsRes] = await Promise.all([
    supabaseAdmin
      .from('pos_products')
      .select('id, name, price, image_url, description, status, track_stock, track_inventory, stock_quantity, category, ' + LICENCE_COLUMNS)
      .eq('business_id', biz.id as string)
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('featured', { ascending: false, nullsFirst: false })
      .order('sort_order', { ascending: true, nullsFirst: false })
      .order('name')
      .limit(6),
    supabaseAdmin
      .from('loyalty_reward_rules')
      .select('threshold_value')
      .eq('business_id', biz.id as string)
      .eq('is_active', true)
      // Only a 'redemption' keeps points here; other rules keep dollars or a visit number (TILL-FIX-1 P2).
      .eq('rule_type', 'redemption')
      .gt('threshold_value', 0)
      .order('threshold_value', { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from('community_posts')
      .select('title, body, media_urls')
      .eq('business_id', biz.id as string)
      .eq('status', 'published')
      .not('media_urls', 'is', null)
      .order('published_at', { ascending: false })
      .limit(2),
  ])

  const { enabled: ordering } = await loadPublicOrdering(biz.id as string)
  const menu = await loadActiveMenu(biz.id as string, biz.timezone as string | null)
  type Counted = { status: string | null; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null }
  // The stock figures choose "sold out" here and stay here: they used to go to the browser with each item.
  const products: ProdRow[] = (onMenu((await onOfferNow(biz.id as string, (productsRes.data ?? []) as unknown as Array<MenuItem & { status: string | null; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null }>, ordering)).rows, menu) as Array<ProdRow & Counted>).map(({ stock_quantity, track_stock, track_inventory, ...p }) => ({ ...p, status: shownStatus({ ...p, stock_quantity, track_stock, track_inventory }, ordering) })).map(({ track_stock, track_inventory, stock_quantity, ...p }) => ({ ...p, status: shownStatus({ ...p, track_stock, track_inventory, stock_quantity }, ordering) })) as ProdRow[]
  const rewardThreshold: number | null = (rewardRes.data as { threshold_value?: number | null } | null)?.threshold_value ?? null
  const posts: PostRow[] = (postsRes.data ?? []) as PostRow[]

  // CX-APP-2 — the season the owner switched on, from items that can be bought right now.
  const app = await loadApp(biz.id as string)
  let slides: SeasonSlide[] = []
  if (app.home.on) {
    const { data: picked, error: pickErr } = await supabaseAdmin.from('pos_products').select('id, name, price, image_url, status, track_stock, track_inventory, stock_quantity, category, ' + LICENCE_COLUMNS)
      .eq('business_id', biz.id as string).eq('is_active', true).is('deleted_at', null).in('id', app.home.slides.map(s => s.product_id)).limit(6)
    if (pickErr) console.error('[hub] season items unread:', pickErr.message)
    const now = await onOfferNow(biz.id as string, (picked ?? []) as unknown as Array<MenuItem & { status: string | null; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null }>, ordering)
    slides = app.home.slides.flatMap(s => {
      const p = onMenu(now.rows.map(x => ({ ...x, description: null })) as Array<MenuItem & { status: string | null; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null }>, menu).find(x => x.id === s.product_id)
      return p?.image_url && !isSoldOut({ status: shownStatus(p, ordering) }) ? [{ ...s, name: p.name as string, price: Number(p.price) || 0, image_url: p.image_url as string }] : []
    })
  }

  // Hero: first published post with media
  const heroPost = posts[0] ?? null
  const heroImageUrl: string | null = (heroPost?.media_urls ?? [])[0] ?? (biz.community_cover_url as string | null) ?? null
  const [facts, tables] = await Promise.all([loadHomeFacts(biz as unknown as HomeBiz), biz.bookings_enabled && features.includes('booking') ? freeToday(biz.id as string, biz.timezone as string | null).catch((e: Error) => { console.error('[hub] tables unread:', e.message); return [] }) : []])

  // "What's new" card: use same post (or second post if available)
  const newsPost = posts[0] ?? null
  const latestPost: HubBusiness['latestPost'] = newsPost ? {
    title: newsPost.title ?? '',
    excerpt: (newsPost.body ?? '').slice(0, 120),
    imageUrl: (newsPost.media_urls ?? [])[0] ?? null,
  } : null

  // The card led to "not available" when the shop has no programme or is not taking members, as the booking card once did.
  const { data: programme, error: progErr } = await supabaseAdmin.from('pos_loyalty_config').select('program_enabled, public_enrol_enabled').eq('business_id', biz.id as string).maybeSingle()
  if (progErr) console.error('[hub] loyalty read failed:', progErr.message)
  const joinable = !!programme && programme.program_enabled !== false && programme.public_enrol_enabled !== false

  const business: HubBusiness = {
    id: biz.id as string,
    name: (biz.name as string) ?? 'Our shop',
    slug: (biz.slug as string) ?? slug,
    city: (biz.suburb as string | null) ?? (biz.city as string | null) ?? null,
    bio: (biz.community_bio as string | null) ?? null,
    logoUrl: (biz.logo_url as string | null) ?? null,
    verified: !!biz.community_verified,
    features: joinable ? features : features.filter(f => f !== 'loyalty'),
    // The card showed whenever a link name was saved, also with bookings switched off, and led nowhere.
    bookingSlug: biz.bookings_enabled ? ((biz.booking_link_slug as string | null) || (biz.slug as string)) : null,
    website: (biz.website as string | null) ?? null,
    reviewUrl,
    products,
    rewardThreshold,
    heroImageUrl,
    latestPost,
    season: slides.length ? { name: app.home.season, slides } : null,
    gifts: app.gifts.on,
    facts: { tables, status: facts.status, today: facts.today, hours: facts.hours, address: facts.address, mapsUrl: facts.mapsUrl, phone: facts.phone, photos: facts.photos, ...(features.includes('review') ? { reviews: facts.reviews, rating: facts.rating } : { reviews: [], rating: null }) },
  }

  // The visit is counted by HubClient (/api/hub/click). A second count here was written but never sent.

  // Session-gated customer data for hero/pill
  const session = await getCxSessionServer(biz.id as string)
  let initialCustomer: CxCustomer | null = null
  if (session) {
    const cRow = await resolveCxCustomer<{
      id: string; name: string | null; points_balance: number | null; loyalty_tier: string | null
      visit_count: number | null; stamps_count: number | null; total_spent: string | null
      last_visit_at: string | null; loyalty_identity_id: string | null
    }>(session.identity_id, biz.id as string, 'id, name, points_balance, loyalty_tier, visit_count, stamps_count, total_spent, last_visit_at, loyalty_identity_id')
    if (cRow) {
      const c = cRow as {
        id: string; name: string | null; points_balance: number | null; loyalty_tier: string | null
        visit_count: number | null; stamps_count: number | null; total_spent: string | null
        last_visit_at: string | null; loyalty_identity_id: string | null
      }
      const [walletRes, usualRes] = await Promise.all([
        supabaseAdmin
          .from('loyalty_preload_accounts')
          .select('balance, currency')
          .eq('business_id', biz.id as string)
          .eq('customer_id', c.id)
          .maybeSingle(),
        supabaseAdmin
          .from('pos_online_orders')
          .select('items')
          .eq('business_id', biz.id as string)
          .eq('customer_id', c.id)
          .eq('status', 'completed')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ])
      const walletData = walletRes.data as { balance?: number | null; currency?: string | null } | null
      let usualProduct: CxCustomer['usual_product'] = null
      const items = ((usualRes.data as { items?: unknown[] } | null)?.items ?? []) as Array<{
        product_name?: string; unit_price?: number; product_id?: string; image_url?: string | null
      }>
      if (items[0]?.product_name) {
        const first = items[0]
        usualProduct = {
          name: first.product_name ?? '',
          price: Number(first.unit_price ?? 0),
          image_url: first.image_url ?? null,
          product_id: first.product_id ?? null,
          ready_minutes: await venueReadyMinutes(biz.id as string),
        }
      }
      initialCustomer = {
        customer_id: c.id,
        name: c.name ?? '',
        points_balance: Number(c.points_balance) || 0,
        loyalty_tier: c.loyalty_tier ?? null,
        visit_count: Number(c.visit_count) || 0,
        stamps_count: Number(c.stamps_count) || 0,
        total_spent: (Number(c.total_spent) || 0).toFixed(2),
        loyalty_identity_id: c.loyalty_identity_id ?? null,
        wallet_balance: Number(walletData?.balance ?? 0),
        wallet_currency: walletData?.currency ?? 'AUD',
        challenges: await weekChallenges(biz.id as string, c.id),
        recent_txns: [],
        preload_txns: [],
        usual_product: usualProduct,
        card: app.card.on ? await loadCard(biz.id as string, c.id) : null,
      }
    }
  }

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: business.name,
    url: 'https://www.ariaos.site/' + business.slug,
  }
  if (business.logoUrl) { jsonLd.image = business.logoUrl; jsonLd.logo = business.logoUrl }
  if (business.city) jsonLd.address = { '@type': 'PostalAddress', addressLocality: business.city, addressCountry: 'AU' }
  const at = await getBusinessAddress(biz.id as string), base = 'https://www.ariaos.site/'
  Object.assign(jsonLd, homeJsonLd(facts, { food: shopWords(biz.industry as string | null, biz.industry_subtype as string | null).food, menuUrl: base + business.slug + '/menu', bookUrl: business.bookingSlug ? base + 'book/' + business.bookingSlug : null, address: at && { line1: at.address_line1, suburb: at.suburb, state: at.state, postcode: at.postcode, country: at.country, lat: at.lat, lng: at.lng } }))
  if (business.bio) jsonLd.description = business.bio
  const sameAs = [business.website, biz.google_business_url as string | null].filter(Boolean)
  if (sameAs.length > 0) jsonLd.sameAs = sameAs

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <HubClient business={business} initialCustomer={initialCustomer} />
    </>
  )
}