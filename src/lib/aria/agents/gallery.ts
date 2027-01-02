import { ROLE_TEMPLATES, type RoleTemplate } from './roles'
import { businessType } from '@/lib/industry/business-type'

/**
 * M45 — ready-made agents to hire with one press. Each is a name, one of the built-in job skills (code that reads the shop's own records)
 * and when it starts. Nothing here pays for AI, and nothing here sends, orders or changes anything.
 */
export type Venue = 'cafe' | 'restaurant' | 'bottle_shop'
export interface GalleryAgent extends Omit<RoleTemplate, 'id'> { id: string; good_for: readonly Venue[]; does: string }

const ALL: readonly Venue[] = ['cafe', 'restaurant', 'bottle_shop']
const role = (id: RoleTemplate['id'], does: string, good_for: readonly Venue[] = ALL): GalleryAgent => ({ ...ROLE_TEMPLATES.find(r => r.id === id)!, does, good_for })

export const GALLERY: readonly GalleryAgent[] = [
  role('closer', 'Adds up the day after you close: takings, payment types, refunds, voids, best sellers and the cash drawer.'),
  { id: 'stock_watcher', name: 'The Stock Watcher', skill: 'order', schedule: 'on_low_stock', good_for: ALL, duty: 'drafts a supplier order when something runs low — drafts only, nothing is sent',
    does: 'When something runs low, drafts an order for you to check.' },
  role('buyer', 'Every Monday morning, drafts the week’s supplier order from stock and the last four weeks of sales.'),
  role('roster_keeper', 'Every Thursday, drafts next week’s roster, leaves out people on leave and works out the wages.'),
  { id: 'review_replier', name: 'The Review Helper', skill: 'reviews', schedule: 'on_new_review', good_for: ALL, duty: 'drafts a reply to each review you have not answered — you post them yourself',
    does: 'When a new Google review comes in, drafts a reply for you to post.' },
  { id: 'margin_keeper', name: 'The Margin Keeper', skill: 'menu', schedule: 'on_supplier_bill', good_for: ALL, duty: 'lists your thinnest margins at today’s costs — it never changes a price',
    does: 'When a supplier bill arrives, lists what you now make the least on.' },
  role('host', 'Before you open, says which regulars usually come in today and what they have.', ['cafe', 'restaurant']),
  { id: 'weekend_buyer', name: 'The Weekend Buyer', skill: 'order', schedule: 'wed_10:00', good_for: ['bottle_shop'], duty: 'drafts the supplier order before the weekend — drafts only, nothing is sent',
    does: 'Every Wednesday, drafts the order you need in before the weekend.' },
  { id: 'bas_helper', name: 'The BAS Helper', skill: 'bas', schedule: 'quarterly', good_for: ALL, duty: 'adds up the GST for the quarter you are about to lodge — you or your accountant lodge it',
    does: 'At the start of each quarter, adds up the GST you need for your BAS.' },
]

export function venueOf(industry: string | null | undefined): Venue | null {
  const t = businessType(industry)
  return t === 'cafe' || t === 'restaurant' ? t : t === 'liquor' ? 'bottle_shop' : null
}
/** The ones made for this kind of shop first; the rest stay on show. A kind we do not know sees the gallery as written. */
export function galleryFor(industry: string | null | undefined): GalleryAgent[] {
  const v = venueOf(industry)
  return v ? [...GALLERY.filter(g => g.good_for.includes(v)), ...GALLERY.filter(g => !g.good_for.includes(v))] : [...GALLERY]
}
