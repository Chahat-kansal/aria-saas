/** NEW LOOK — which of the eight areas a page lives in. Every menu link lands in exactly one; an unknown page goes to Home, never nowhere. */
export const AREAS = ['Home', 'Till', 'Stock', 'Customers', 'Team', 'Money', 'Marketing', 'Warehouse', 'Visa', 'Settings'] as const
export type Area = (typeof AREAS)[number]

const BY_FIRST: Partial<Record<Area, string>> = {
  Till: 'pos delivery bookings customer-tabs cash-up in-store quote-builder gift-cards price-tickets timed-prices surcharge-ban',
  Stock: 'inventory stocktake reorder orders suppliers supplier-import wholesale recipes variance missed-demand parcel-tracking',
  Customers: 'customers inbox loyalty winback churn reviews website-chat community marketplace share',
  Team: 'staff audit-checks compliance shift-reports',
  Money: 'finance cash-flow profit-leaks invoices receipt-scan bas xero slow-day dynamic-pricing try-outs bundles financing billing',
  Marketing: 'marketing studio reels social social-calendar seo competitors ad-network promotions',
  Settings: 'settings locations integrations scam-check support system-health import-data',
  Warehouse: 'warehouse',
}
const AREA_OF = new Map(Object.entries(BY_FIRST).flatMap(([a, l]) => l!.split(' ').map(k => [k, a as Area] as const)))

export function areaOf(href: string): Area {
  const path = href.split(/[?#]/)[0]
  if (path.startsWith('/visa')) return 'Visa'
  if (path === '/pos' || path.startsWith('/pos/')) return 'Till'
  if (path.includes('/staff/inventory-team')) return 'Stock'
  return AREA_OF.get(path.replace(/^\/dashboard\/?/, '').split('/')[0]) ?? 'Home'
}

/** Pages that exist today but have no menu link of their own. "Everything" lists them so they can be found. */
export const UNLISTED: { href: string; label: string }[] = [
  ['/dashboard/aria', 'Aria workspace'], ['/dashboard/aria/files', 'Files'], ['/dashboard/aria/goals', 'Goals'], ['/dashboard/aria/make', 'Make something'], ['/dashboard/aria/memory', 'What Aria remembers'], ['/dashboard/aria/toolkit', 'Toolkit'],
  ['/dashboard/ask-aria/classic', 'Ask Aria, classic view'], ['/dashboard/ask-aria/ax', 'Ask Aria, new view'], ['/dashboard/ask-aria/intelligence', 'Ask Aria intelligence'], ['/dashboard/daily-briefing', 'Daily briefing'], ['/dashboard/hypotheses', 'Ideas to test'],
  ['/dashboard/pos', 'Till overview'], ['/dashboard/pos/customers', 'Till customers'], ['/dashboard/pos/loyalty', 'Till loyalty'], ['/dashboard/pos/modifiers', 'Modifiers'], ['/dashboard/pos/promotions', 'Till promotions'], ['/dashboard/surcharge-ban', 'Surcharge rules'],
  ['/dashboard/inventory/import', 'Import stock'], ['/dashboard/wholesale/new', 'New wholesale order'], ['/dashboard/loyalty', 'Loyalty'], ['/dashboard/customers/winback/new', 'New winback'], ['/dashboard/website-chat/conversations', 'Website chat conversations'], ['/dashboard/website-chat/install', 'Install website chat'],
  ['/dashboard/staff/roster', 'Roster'], ['/dashboard/staff/timesheets', 'Timesheets'], ['/dashboard/staff/plan', 'Sales plan'], ['/dashboard/staff/leave', 'Leave'], ['/dashboard/staff/payroll', 'Payroll'], ['/dashboard/staff/permissions', 'Permissions'], ['/dashboard/staff/pos-users', 'Till logins'], ['/dashboard/staff/training', 'Training'], ['/dashboard/staff/messages', 'Team messages'], ['/dashboard/staff/announcements', 'Announcements'], ['/dashboard/staff/new', 'Add a person'], ['/dashboard/staff/people', 'People'], ['/dashboard/staff/hiring', 'Hiring'], ['/dashboard/staff/onboarding', 'New starters'], ['/dashboard/staff/reports', 'Team reports'], ['/dashboard/staff/sites', 'Sites'], ['/dashboard/staff/away', 'Someone is away'], ['/dashboard/staff/rules', 'Roster rules'], ['/dashboard/staff/performance', 'Staff performance'], ['/dashboard/staff/import', 'Bring your team across'], ['/dashboard/staff/handbook', 'Handbook'],
  ['/dashboard/financing', 'Financing'], ['/dashboard/billing', 'Billing'], ['/dashboard/compliance/decisions', 'What Aria decides'], ['/dashboard/compliance/food', 'Food safety record'], ['/dashboard/promotions', 'Promotions'], ['/dashboard/social/connect', 'Connect social accounts'], ['/dashboard/social-calendar', 'Social calendar'],
  ['/dashboard/settings', 'All settings'], ['/dashboard/settings/business', 'Business details'], ['/dashboard/settings/businesses', 'Your businesses'], ['/dashboard/settings/audit-log', 'Audit log'], ['/dashboard/import-data', 'Import data'], ['/dashboard/support', 'Support'], ['/dashboard/system-health', 'System health'],
  ['/dashboard/warehouse', 'Warehouse home'], ['/dashboard/warehouse/replenish', 'Replenish'],
].map(([href, label]) => ({ href, label }))
/** Opened from inside another page or only for building Aria, so a link on their own would lead nowhere. */
export const NOT_LISTED = [/* links on Finance */ '/dashboard/finance/payment-fees', '/dashboard/finance/sale-records', /* a link on Weekly, Shift, Scheduled and the till's reports */ '/dashboard/reports', '/dashboard/debug', '/dashboard/dev/motion', '/dashboard/staff/timecard', /* a link on Connections */ '/dashboard/settings/connections/developer', /* a button on Compliance */ '/dashboard/compliance/refused', /* a link on Aria capabilities and on each customer */ '/dashboard/customers/privacy', /* a link on Agents, and on the jobs strip in Ask */ '/dashboard/agents/now', /* a link on Waiting on you */ '/dashboard/approvals/after', /* a link on Aria's toolkit */ '/dashboard/aria/checklist']

export interface NavLink { href: string; label: string; target?: string; flag?: string }
export function groupByArea<T extends NavLink>(items: T[]): { area: Area; items: T[] }[] {
  return AREAS.map(area => ({ area, items: items.filter(i => areaOf(i.href) === area) })).filter(g => g.items.length > 0)
}
