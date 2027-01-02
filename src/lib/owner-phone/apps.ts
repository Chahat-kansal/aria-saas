/**
 * ARIA-PHONE-1 — THE PHONE'S APPS. Pure data and rules, no I/O.
 *
 * Every Aria feature is an app: its icon opens the REAL page that already exists, never a copy of it.
 * The phone's own apps are opened by handing the phone a link it understands (or, inside the Android
 * app, by asking Android to open the installed app).
 */
export type Domain = 'money' | 'people' | 'growth' | 'supply' | 'compliance'
export interface PhoneApp {
  id: string
  label: string
  href: string
  /** long-press: straight to the two or three pages people open most in this area */
  quick?: { label: string; href: string }[]
  /** decisions in this area badge this icon */
  domain?: Domain
  /** shown to a linked manager too. Dashboard pages are the owner's, so almost none are. */
  member?: boolean
}

const base = (slug: string) => '/owner/' + encodeURIComponent(slug)

export function dockApps(slug: string): PhoneApp[] {
  return [
    { id: 'aria', label: 'Aria', href: base(slug) + '/aria', member: true },
    { id: 'messages', label: 'Messages', href: '/dashboard/inbox/conversations' },
    { id: 'today', label: 'Today', href: base(slug), member: true },
    // Watch only: the phone never rings up a sale. This is the till overview, not the till.
    { id: 'till', label: 'Till', href: '/dashboard/pos' },
  ]
}

/** ARIA-PHONE-6 — the three 3D rooms. They look and never change anything. The owner's only: they hold bills, prices and takings. */
export function spaceApps(slug: string): PhoneApp[] {
  return [
    { id: 'my-shop', label: 'My shop', href: base(slug) + '/space/shop' },
    { id: 'shelf', label: 'Shelf', href: base(slug) + '/space/shelf', quick: [{ label: 'What to reorder', href: '/dashboard/reorder' }] },
    { id: 'sales-3d', label: 'Sales 3D', href: base(slug) + '/space/sales' },
    { id: 'replay', label: 'Replay', href: base(slug) + '/space/replay' },
    { id: 'clock-off', label: 'Clock off', href: base(slug) + '/rest' },
  ]
}

/** The dock of the two picture designs: calls, texts, Aria and the camera. What it replaces moves to the home screen, so nothing is lost. */
export const PICTURE_DOCK = ['sys-phone', 'sys-sms', 'aria', 'sys-camera']

export const HOME_APPS: PhoneApp[] = [
  { id: 'stock', label: 'Stock', href: '/dashboard/inventory', domain: 'supply', quick: [{ label: 'Count stock', href: '/dashboard/stocktake' }, { label: 'What to reorder', href: '/dashboard/reorder' }, { label: 'Suppliers', href: '/dashboard/suppliers' }] },
  { id: 'team', label: 'Team', href: '/dashboard/staff', domain: 'people', quick: [{ label: 'Roster', href: '/dashboard/staff/roster' }, { label: 'Leave', href: '/dashboard/staff/leave' }, { label: 'Timesheets', href: '/dashboard/staff/timesheets' }] },
  { id: 'bookings', label: 'Bookings', href: '/dashboard/bookings' },
  { id: 'loyalty', label: 'Loyalty', href: '/dashboard/loyalty', quick: [{ label: 'Win back regulars', href: '/dashboard/winback' }, { label: 'Gift cards', href: '/dashboard/gift-cards' }] },
  { id: 'money', label: 'Money', href: '/dashboard/finance', domain: 'money', quick: [{ label: 'Cash flow', href: '/dashboard/cash-flow' }, { label: 'Profit leaks', href: '/dashboard/profit-leaks' }] },
  { id: 'reports', label: 'Reports', href: '/dashboard/weekly-reports' },
  { id: 'marketing', label: 'Marketing', href: '/dashboard/marketing', domain: 'growth', quick: [{ label: 'Aria Studio', href: '/dashboard/studio' }, { label: 'Social posts', href: '/dashboard/social' }] },
  { id: 'customers', label: 'Customers', href: '/dashboard/customers' },
  { id: 'invoices', label: 'Invoices', href: '/dashboard/invoices', quick: [{ label: 'Scan a receipt', href: '/dashboard/receipt-scan' }] },
  { id: 'reviews', label: 'Reviews', href: '/dashboard/reviews' },
  { id: 'compliance', label: 'Compliance', href: '/dashboard/compliance', domain: 'compliance' },
  { id: 'settings', label: 'Settings', href: '/dashboard/settings' },
]

export type PhoneKind = 'ios' | 'android' | 'other'
export function phoneKind(ua: string, touchPoints = 0): PhoneKind {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'ios'
  return /Android/.test(ua) ? 'android' : 'other'
}

/** camera and photos are handled by a file picker, so they carry an action instead of a link. */
export const CAMERA = '#camera'
export const PHOTOS = '#photos'

/** The phone's own apps that a web page is allowed to open. An iPhone has no link that opens an empty dialler. */
export function systemApps(kind: PhoneKind): PhoneApp[] {
  const all: PhoneApp[] = [
    { id: 'sys-phone', label: 'Phone', href: 'tel:', member: true },
    { id: 'sys-sms', label: 'Texts', href: 'sms:', member: true },
    { id: 'sys-mail', label: 'Email', href: 'mailto:', member: true },
    { id: 'sys-camera', label: 'Camera', href: CAMERA, member: true },
    { id: 'sys-photos', label: 'Photos', href: PHOTOS, member: true },
    { id: 'sys-maps', label: 'Maps', href: 'https://www.google.com/maps', member: true },
    { id: 'sys-calendar', label: 'Calendar', href: 'https://calendar.google.com', member: true },
    { id: 'sys-web', label: 'Web', href: 'https://www.google.com', member: true },
  ]
  return kind === 'ios' ? all.filter(a => a.id !== 'sys-phone') : kind === 'other' ? all.filter(a => a.id !== 'sys-phone' && a.id !== 'sys-sms') : all
}

export interface LibraryLink { href: string; label: string; industryFlag?: string }

/** Which areas a shop sees: warehouse and visa pages only belong to those businesses. */
const ONLY: [string, string][] = [['/dashboard/warehouse', 'warehouse'], ['/visa', 'visa']]

/** Every page this business has, once each. The till itself is left out on purpose: the phone watches, the counter sells. */
export function libraryLinks(lists: LibraryLink[][], industry: string, disabled: string[]): LibraryLink[] {
  const seen = new Set<string>(), off = new Set(disabled), out: LibraryLink[] = []
  for (const i of lists.flat()) {
    if (seen.has(i.href) || i.href === '/owner' || i.href === '/pos' || i.href.startsWith('/pos/')) continue
    if (i.industryFlag && off.has(i.industryFlag)) continue
    const only = ONLY.find(([p]) => i.href.startsWith(p))
    if (only && !industry.toLowerCase().includes(only[1])) continue
    seen.add(i.href)
    out.push({ href: i.href, label: i.label })
  }
  return out.sort((a, b) => a.label.localeCompare(b.label))
}

export interface Arrangement { hidden: string[]; added: { href: string; label: string }[] }
export const EMPTY: Arrangement = { hidden: [], added: [] }

/** Saved arrangements are user data from this device: anything malformed falls back to the default, never to a blank phone. */
export function readArrangement(raw: string | null): Arrangement {
  try {
    const v = JSON.parse(raw ?? '') as Partial<Arrangement>
    return {
      hidden: Array.isArray(v.hidden) ? v.hidden.filter(x => typeof x === 'string') : [],
      added: Array.isArray(v.added) ? v.added.filter(a => a && typeof a.label === 'string' && typeof a.href === 'string' && /^\/(dashboard|visa|owner)(\/|\?|$)/.test(a.href)) : [],
    }
  } catch { return EMPTY }
}

/** How many rows a page holds and the gap between them, from its height and the height of one icon with its name. */
export function fitRows(height: number, row: number): { rows: number; gap: number } {
  const rows = Math.max(3, Math.min(8, Math.floor((height + 10) / (row + 10)) || 3))
  return { rows, gap: Math.max(6, Math.min(26, Math.floor((height - rows * row) / (rows - 1)) || 6)) }
}
/** Home screen pages. `tops[i]` is how many rows the cards at the top of page i take. Nothing is ever cut off: the pages turn sideways. */
export function paginate<T>(items: T[], rows: number, tops: number[]): T[][] {
  const out: T[][] = []
  for (let i = 0, p = 0; i < items.length || p < tops.length; p++) { const n = Math.max(1, rows - (tops[p] ?? 0)) * 4; out.push(items.slice(i, i + n)); i += n }
  return out
}
export const badgeText = (n: number) => (n > 99 ? '99+' : String(n))

/** Show the glance screen when the phone was last used a while ago, not on every tap back to home. */
export const GLANCE_AFTER_MS = 20 * 60 * 1000
export function showGlance(lastUsed: number | null, now: number): boolean {
  return lastUsed === null || !(now - lastUsed < GLANCE_AFTER_MS)
}
