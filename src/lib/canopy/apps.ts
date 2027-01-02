/** CANOPY-OS-1 — the apps. One line each: the desktop, dock, search and windows all read this list, so a new app is a new line. An owner can add any Aria page as an app too. */
import { servesFoodByDefault } from '@/lib/industry/business-type'
import { UNLISTED } from '@/components/dashboard/next/areas'
export type Group = 'Sell' | 'Run' | 'You' | 'Yours'
export interface CanopyApp { id: string; name: string; icon: string; group: Group; /** A page of Aria, or null for a part Canopy draws itself. */ route: string | null; w: number; h: number; staff?: boolean; fits?: (industry: string | null) => boolean; more?: string; /** Narrower than this it stops being usable: the Till folds into a phone, with no products in sight. */ min?: number }

export const APPS: CanopyApp[] = [
  { id: 'today', name: 'Today', icon: 'today', group: 'Sell', route: null, w: 760, h: 620, more: 'open close shift day takings cash up' },
  { id: 'till', name: 'Till', icon: 'till', group: 'Sell', route: '/pos/terminal', w: 1080, h: 660, min: 800, staff: true, more: 'pos register sell payment' },
  { id: 'orders', name: 'Orders', icon: 'orders', group: 'Sell', route: '/pos/online-orders', w: 900, h: 620, staff: true, more: 'online pickup delivery customer' },
  { id: 'bookings', name: 'Bookings', icon: 'calendar', group: 'Sell', route: '/dashboard/bookings', w: 980, h: 640, more: 'calendar tables reservations' },
  { id: 'gifts', name: 'Gift Cards', icon: 'gift', group: 'Sell', route: '/dashboard/gift-cards', w: 860, h: 600, more: 'voucher' },
  { id: 'customers', name: 'Customers', icon: 'heart', group: 'Sell', route: '/dashboard/customers', w: 960, h: 640, more: 'loyalty members' },
  { id: 'stock', name: 'Stock', icon: 'stock', group: 'Run', route: '/dashboard/inventory', w: 980, h: 640, more: 'inventory products count' },
  { id: 'kitchen', name: 'Kitchen', icon: 'kitchen', group: 'Run', route: '/pos/kitchen', w: 960, h: 620, fits: servesFoodByDefault, more: 'dockets kds' },
  { id: 'team', name: 'Team', icon: 'people', group: 'Run', route: '/dashboard/staff', w: 1000, h: 660, more: 'staff roster hours pay' },
  { id: 'purchases', name: 'Purchase orders', icon: 'orders', group: 'Run', route: '/pos/orders', w: 900, h: 620, more: 'buying supplier order stock receive' },
  { id: 'suppliers', name: 'Suppliers', icon: 'truck', group: 'Run', route: '/pos/suppliers', w: 900, h: 600, more: 'orders deliveries' },
  { id: 'shop', name: 'Shop', icon: 'shop', group: 'Run', route: null, w: 820, h: 560, more: 'floor venue 3d tables map' },
  { id: 'reports', name: 'Reports', icon: 'chart', group: 'Run', route: '/pos/reports', w: 960, h: 640, more: 'sales figures' },
  { id: 'money', name: 'Money', icon: 'coins', group: 'You', route: '/dashboard/finance', w: 980, h: 640, more: 'finance profit bills cash' },
  { id: 'inbox', name: 'Inbox', icon: 'mail', group: 'You', route: '/dashboard/inbox', w: 960, h: 620, more: 'messages mail' },
  { id: 'marketing', name: 'Marketing', icon: 'megaphone', group: 'You', route: '/dashboard/marketing', w: 960, h: 640, more: 'campaign social posts' },
  { id: 'studio', name: 'Studio', icon: 'paint', group: 'You', route: '/dashboard/studio', w: 1040, h: 680, more: 'images design poster' },
  { id: 'reviews', name: 'Reviews', icon: 'star', group: 'You', route: '/dashboard/reviews', w: 900, h: 620, more: 'google rating' },
  { id: 'files', name: 'Files', icon: 'folder', group: 'You', route: '/dashboard/aria/files', w: 900, h: 600, more: 'documents reports pdf' },
  { id: 'till-look', name: 'POS settings', icon: 'gear', group: 'You', route: '/pos/settings#till-design', w: 820, h: 660, more: 'till design register docket counter tiles light dark look setting customer display' },
  { id: 'look', name: 'Look', icon: 'leaf', group: 'You', route: null, w: 560, h: 560, more: 'theme wallpaper dock appearance dark light' },
  { id: 'settings', name: 'Settings', icon: 'gear', group: 'You', route: '/dashboard/settings', w: 960, h: 640 },
]
export const DOCK = ['today', 'till', 'orders', 'stock', 'team', 'money', 'shop']
/** Aria's own window, opened by asking her something. */
export const ARIA: CanopyApp = { id: 'aria', name: 'Aria', icon: '', group: 'You', route: '/dashboard/ask-aria', w: 860, h: 660 }

const key = (route: string) => 'page:' + route
export const pageApp = (route: string, name: string): CanopyApp => ({ id: key(route), name, icon: 'puzzle', group: 'Yours', route, w: 960, h: 640 })
/** Pages that are not an app of their own yet: found by search, and kept as an app if the owner wants. */
export const PAGES = UNLISTED.filter(p => !APPS.some(a => a.route === p.href)).map(p => pageApp(p.href, p.label))

export const appsFor = (industry: string | null, staff: boolean, kept: CanopyApp[] = []): CanopyApp[] =>
  staff ? APPS.filter(a => a.staff) : [...APPS.filter(a => !a.fits || a.fits(industry)), ...kept]
export function search(q: string, apps: CanopyApp[], staff: boolean): CanopyApp[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return apps
  const hit = (a: CanopyApp) => { const s = `${a.name} ${a.more ?? ''} ${a.route ?? ''}`.toLowerCase(); return words.every(w => s.includes(w)) }
  const have = new Set(apps.map(a => a.id))
  const found = [...apps, ...(staff ? [] : PAGES.filter(p => !have.has(p.id)))].filter(hit)
  return found.sort((a, b) => Number(b.name.toLowerCase().startsWith(words[0])) - Number(a.name.toLowerCase().startsWith(words[0]))).slice(0, 18)
}
