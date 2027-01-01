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
  color: string
  icon: string
  /** decisions in this area badge this icon */
  domain?: Domain
  /** shown to a linked manager too. Dashboard pages are the owner's, so almost none are. */
  member?: boolean
}

const base = (slug: string) => '/owner/' + encodeURIComponent(slug)

export function dockApps(slug: string): PhoneApp[] {
  return [
    { id: 'aria', label: 'Aria', href: base(slug) + '/aria', color: '#3f9a72', icon: 'Sparkles', member: true },
    { id: 'messages', label: 'Messages', href: '/dashboard/inbox/conversations', color: '#2f7bff', icon: 'MessageCircle' },
    { id: 'today', label: 'Today', href: base(slug), color: '#d98a12', icon: 'Sun', member: true },
    // Watch only: the phone never rings up a sale. This is the till overview, not the till.
    { id: 'till', label: 'Till', href: '/dashboard/pos', color: '#0c8f8f', icon: 'Store' },
  ]
}

export const HOME_APPS: PhoneApp[] = [
  { id: 'stock', label: 'Stock', href: '/dashboard/inventory', color: '#a9651f', icon: 'Package', domain: 'supply' },
  { id: 'team', label: 'Team', href: '/dashboard/staff', color: '#7d4df0', icon: 'Users', domain: 'people' },
  { id: 'bookings', label: 'Bookings', href: '/dashboard/bookings', color: '#e8543f', icon: 'CalendarCheck' },
  { id: 'loyalty', label: 'Loyalty', href: '/dashboard/loyalty', color: '#e23f7a', icon: 'Heart' },
  { id: 'money', label: 'Money', href: '/dashboard/finance', color: '#0f9159', icon: 'DollarSign', domain: 'money' },
  { id: 'reports', label: 'Reports', href: '/dashboard/weekly-reports', color: '#2f6fe0', icon: 'ChartColumn' },
  { id: 'marketing', label: 'Marketing', href: '/dashboard/marketing', color: '#bd38d3', icon: 'Megaphone', domain: 'growth' },
  { id: 'customers', label: 'Customers', href: '/dashboard/customers', color: '#1788cf', icon: 'UserRound' },
  { id: 'invoices', label: 'Invoices', href: '/dashboard/invoices', color: '#566178', icon: 'FileText' },
  { id: 'reviews', label: 'Reviews', href: '/dashboard/reviews', color: '#c68a00', icon: 'Star' },
  { id: 'compliance', label: 'Compliance', href: '/dashboard/compliance', color: '#39708c', icon: 'ShieldCheck', domain: 'compliance' },
  { id: 'settings', label: 'Settings', href: '/dashboard/settings', color: '#6c7587', icon: 'Settings' },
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
    { id: 'sys-phone', label: 'Phone', href: 'tel:', color: '#14a44d', icon: 'Phone', member: true },
    { id: 'sys-sms', label: 'Texts', href: 'sms:', color: '#2f7bff', icon: 'MessageSquareText', member: true },
    { id: 'sys-mail', label: 'Email', href: 'mailto:', color: '#5158dd', icon: 'Mail', member: true },
    { id: 'sys-camera', label: 'Camera', href: CAMERA, color: '#4c5468', icon: 'Camera', member: true },
    { id: 'sys-photos', label: 'Photos', href: PHOTOS, color: '#dd5596', icon: 'Image', member: true },
    { id: 'sys-maps', label: 'Maps', href: 'https://www.google.com/maps', color: '#0e9470', icon: 'MapPin', member: true },
    { id: 'sys-calendar', label: 'Calendar', href: 'https://calendar.google.com', color: '#dd6510', icon: 'Calendar', member: true },
    { id: 'sys-web', label: 'Web', href: 'https://www.google.com', color: '#0b9db0', icon: 'Globe', member: true },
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

/** Rows of icons a turned page can hold, from its height and the size of an icon. Label and gap add 42, the top margin 20. */
export const rowsThatFit = (height: number, icon: number) => Math.max(2, Math.min(6, Math.floor((height - 2) / (icon + 42))))
export const badgeText = (n: number) => (n > 99 ? '99+' : String(n))

/** Show the glance screen when the phone was last used a while ago, not on every tap back to home. */
export const GLANCE_AFTER_MS = 20 * 60 * 1000
export function showGlance(lastUsed: number | null, now: number): boolean {
  return lastUsed === null || !(now - lastUsed < GLANCE_AFTER_MS)
}
