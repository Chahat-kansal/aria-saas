import type { Line, Need, RecordType } from './words'

/** What the person looking may see. The owner sees all of it; a manager, or whoever is signed in on the till, sees what their own permissions allow. */
export interface Viewer { owner: boolean; cost: boolean; sales: boolean; contact: boolean; customers: boolean }
type Flags = Record<string, unknown>
export const OWNER: Viewer = { owner: true, cost: true, sales: true, contact: true, customers: true }
export const viewerFrom = (f: Flags): Viewer => ({ owner: false, cost: f.can_view_cost_price === true, sales: f.can_view_reports === true, contact: f.can_view_customer_contact === true, customers: f.can_manage_customers === true || f.can_view_customer_contact === true })
/** Two people at once (an owner's login with a staff member signed in on the till): only what both may see. Never more. */
export const both = (a: Viewer, b: Viewer): Viewer => ({ owner: a.owner && b.owner, cost: a.cost && b.cost, sales: a.sales && b.sales, contact: a.contact && b.contact, customers: a.customers && b.customers })
export const mayOpen = (v: Viewer, t: RecordType) => (t === 'customer' || t === 'crm_customer' ? v.customers : t === 'sale' ? v.sales : true)
export function forViewer(lines: Line[], v: Viewer): Line[] {
  const may = (n: Need) => (n === 'owner' ? v.owner : v[n])
  // Undo goes through the owner's own route, so it is offered to the owner only.
  return lines.filter(l => (l.needs ?? []).every(may)).map(({ needs: _needs, undo_id, undo_says, ...l }) => (v.owner && undo_id ? { ...l, undo_id, undo_says } : l))
}
