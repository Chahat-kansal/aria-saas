/**
 * EXTERNAL-1 — every link a venue has that is opened outside the dashboard, in one list, so the owner can
 * find, copy, open and print each one. Several had no way in at all (the staff inventory app, the pickup
 * screen, the ambient screen). A link that would open on "not available" says what to switch on instead.
 */
import { PUBLIC_ORIGIN } from './site-url'

export type VenueLink = {
  key: string
  group: 'customers' | 'staff' | 'screens'
  title: string
  who: string
  url: string
  /** null = working. Otherwise: why it does not work yet, and where to fix it. */
  off: { text: string; href: string; action: string } | null
  /** Worth printing on paper. */
  qr: boolean
}

export type LinkFacts = {
  businessId: string
  slug: string
  bookingSlug: string | null
  bookingsEnabled: boolean
  orderingEnabled: boolean
  storeSlug: string | null
  enrolOpen: boolean
  outlets: Array<{ id: string; name: string | null }>
}

export function venueLinks(f: LinkFacts): VenueLink[] {
  const at = (path: string) => PUBLIC_ORIGIN + path
  const ordering = f.orderingEnabled ? null : { text: 'Online ordering is off. The menu can be read, not ordered from.', href: '/dashboard/pos/online', action: 'Switch it on' }
  const out: VenueLink[] = [
    { key: 'hub', group: 'customers', title: 'Customer page', who: 'Menu, rewards, bookings and news in one place', url: at('/' + f.slug), off: null, qr: true },
    { key: 'menu', group: 'customers', title: 'Menu and ordering', who: 'For tables and the counter', url: at('/menu/' + f.slug), off: ordering, qr: true },
    { key: 'store', group: 'customers', title: 'Online store', who: 'A plain list of products to order from', url: at('/store/' + (f.storeSlug || f.slug)), off: f.orderingEnabled ? null : { text: 'The store is closed until online ordering is on.', href: '/pos/online', action: 'Open store settings' }, qr: true },
    { key: 'book', group: 'customers', title: 'Bookings', who: 'Customers choose a day and time', url: at('/book/' + (f.bookingSlug || f.slug)), off: f.bookingsEnabled ? null : { text: 'Bookings are off.', href: '/dashboard/bookings', action: 'Switch them on' }, qr: true },
    { key: 'loyalty', group: 'customers', title: 'Join rewards', who: 'New members sign up here', url: at('/loyalty/' + f.businessId), off: f.enrolOpen ? null : { text: 'Customers see "coming soon" until joining is open.', href: '/dashboard/loyalty', action: 'Open joining' }, qr: true },
    { key: 'community', group: 'customers', title: 'Community page', who: 'Your posts, reels and offers', url: at('/community/' + f.slug), off: null, qr: true },
    { key: 'inventory', group: 'staff', title: 'Staff inventory app', who: 'Staff sign in with their PIN to count and receive stock', url: at('/inventory/' + f.slug), off: null, qr: true },
    { key: 'staff', group: 'staff', title: 'Staff portal', who: 'Rosters, leave and timesheets. Staff need your invite first', url: at('/staff/login'), off: null, qr: false },
    { key: 'owner', group: 'staff', title: 'Your phone app', who: 'Only for you. Open it on your phone and add it to the home screen', url: at('/owner/' + f.slug), off: null, qr: true },
    ...f.outlets.map((o): VenueLink => ({
      key: 'pickup-' + o.id, group: 'screens', title: 'Pickup screen' + (f.outlets.length > 1 && o.name ? ', ' + o.name : ''), who: 'Names on a flip board as online orders are made and ready, for a TV by the counter',
      url: at('/pickup-display/' + o.id), off: f.orderingEnabled ? null : { text: 'It stays empty until online ordering is on.', href: '/dashboard/pos/online', action: 'Switch it on' }, qr: false,
    })),
    { key: 'display', group: 'screens', title: 'Ambient screen', who: 'A quiet video with your name, for a spare screen', url: at('/display/' + f.slug), off: null, qr: false },
  ]
  return out
}
