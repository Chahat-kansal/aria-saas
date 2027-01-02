import { REPORT_LIBRARY, type ReportType } from '@/lib/inventory/report-types'

/**
 * M265 — every report in one list. The reports themselves stay where they are and every old address still works; this is the one place that
 * says what there is, who it is for, and which of the shared filters it can follow. Nothing here reads anything.
 */
export type Area = 'Sales' | 'Till' | 'Team' | 'Stock' | 'Money' | 'Across the shop' | 'Made by Aria'
export const AREAS: Area[] = ['Sales', 'Till', 'Team', 'Stock', 'Money', 'Across the shop', 'Made by Aria']

export interface LibraryEntry {
  id: string; title: string; what: string; area: Area
  /** The page it opens. `run` ones open in the library instead. */
  href?: string
  /** Worked out by /api/reports/library/run: shown, downloaded and emailed from here. */
  run?: ReportType
  /** Which shared filters it follows. What is not listed says so when that filter is set. */
  dates?: boolean; shop?: boolean; category?: boolean
  /** Pay, tax or the whole business: the owner, never a manager. */
  owner?: boolean
  /** Ask Aria's: when it was made. */
  made_at?: string
  words?: string
}

/** Two reports that join areas (M269). Not in the staff app's list: they put takings beside people's hours. */
export const CROSS_LIBRARY: Array<{ type: ReportType; title: string; blurb: string }> = [
  { type: 'sales_per_hour', title: 'Sales per staffed hour', blurb: 'Takings against the hours people were clocked on, by day and by hour of the day' },
  { type: 'waste_vs_sales', title: 'Waste against sales, by item', blurb: 'What each item sold, what was thrown away, and what that cost' },
]

const PAGES: LibraryEntry[] = [
  { id: 'sales', title: 'Sales', what: 'Takings, number of sales and top products', area: 'Sales', href: '/pos/reports/sales', dates: true, words: 'revenue takings turnover' },
  { id: 'advanced', title: 'Build your own', what: 'Choose what to group by, then export it', area: 'Sales', href: '/pos/reports/advanced', dates: true, words: 'custom advanced builder' },
  { id: 'cashier', title: 'By cashier', what: 'Sales, voids and busiest hours for each person on the till', area: 'Till', href: '/pos/reports/cashier', dates: true, words: 'staff voids' },
  { id: 'closures', title: 'Till closures', what: 'Each time a till was opened and closed, and the cash difference', area: 'Till', href: '/pos/reports/closures', dates: true, words: 'z report register cash up end of day' },
  { id: 'actions', title: 'Till actions', what: 'Every void, price change and sign-in, with who did it', area: 'Till', href: '/pos/reports/actions', dates: true, words: 'audit log overrides' },
  { id: 'tips', title: 'Tips', what: 'Tips by the person who served, cash and card', area: 'Team', href: '/pos/reports/tips', words: 'gratuity' },
  { id: 'commission', title: 'Commission', what: 'Commission rules and what each person earned', area: 'Team', href: '/pos/reports/commission', dates: true, owner: true, words: 'pay' },
  { id: 'staff', title: 'Staff reports', what: 'Rosters, hours, wages and leave, ready to print or your own', area: 'Team', href: '/dashboard/staff/reports', owner: true, words: 'attendance timesheets wages roster labour' },
  { id: 'shift', title: 'Shift reports', what: 'How each shift went, hours and labour this week', area: 'Team', href: '/dashboard/shift-reports', words: 'hours labour' },
  { id: 'stock-page', title: 'Stock levels', what: 'What is on hand, what is low and what is not selling', area: 'Stock', href: '/pos/reports/inventory', words: 'inventory dead stock' },
  { id: 'purchases', title: 'Purchases', what: 'Orders to suppliers', area: 'Stock', href: '/pos/reports/purchases', words: 'purchase orders suppliers' },
  { id: 'transfers-page', title: 'Transfers between shops', what: 'Stock moved from one shop to another', area: 'Stock', href: '/pos/reports/transfers', words: 'outlets' },
  { id: 'weekly', title: 'Weekly business report', what: 'The whole week, with last week beside it', area: 'Money', href: '/dashboard/weekly-reports', owner: true, words: 'summary week' },
  { id: 'bas', title: 'BAS export', what: 'GST on sales and purchases for the quarter', area: 'Money', href: '/pos/reports/bas', owner: true, words: 'gst tax ato quarter' },
  { id: 'leaks', title: 'Profit leaks', what: 'Where money is being lost', area: 'Money', href: '/dashboard/profit-leaks', owner: true, words: 'margin loss' },
  { id: 'fees', title: 'What taking payments costs', what: 'Fees for each way people pay', area: 'Money', href: '/dashboard/finance/payment-fees', owner: true, words: 'card fees eftpos stripe square surcharge merchant' },
  { id: 'scheduled', title: 'Reports sent by email', what: 'What is sent, to whom and when', area: 'Money', href: '/dashboard/settings/reports', owner: true, words: 'schedule email' },
]

const NO_DATES: ReportType[] = ['stock_value', 'dead_stock', 'reorder', 'days_cover', 'expiring']
const SHOP: ReportType[] = ['sold_vs_stock', 'stock_value', 'margin', 'shrinkage_waste', 'dead_stock', 'food_cost_variance']

/** The whole list for this person. `stock` is the stock reports their shop has (visibleReportLibrary). */
export function libraryFor(who: { owner: boolean }, stock = REPORT_LIBRARY): LibraryEntry[] {
  const all: LibraryEntry[] = [
    ...PAGES,
    ...CROSS_LIBRARY.map(r => ({ id: r.type, title: r.title, what: r.blurb, area: 'Across the shop' as const, run: r.type, dates: true, shop: r.type === 'sales_per_hour', category: r.type === 'waste_vs_sales', words: r.type === 'sales_per_hour' ? 'labour productivity splh staff' : 'wastage spoilage' })),
    ...stock.map(r => ({ id: r.type, title: r.title, what: r.blurb, area: 'Stock' as const, run: r.type, dates: !NO_DATES.includes(r.type), shop: SHOP.includes(r.type) })),
  ]
  return all.filter(e => who.owner || !e.owner)
}

export function findReports(all: LibraryEntry[], q: string, area: Area | null): LibraryEntry[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return all.filter(e => (!area || e.area === area) && words.every(w => `${e.title} ${e.what} ${e.area} ${e.words ?? ''}`.toLowerCase().includes(w)))
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
/** The page's address with the shared dates on it. Pages that follow dates read ?from and ?to. */
export const openAt = (e: LibraryEntry, f: { from: string; to: string }): string => (e.href ?? '') + (e.dates && e.href && DAY.test(f.from) && DAY.test(f.to) ? `?from=${f.from}&to=${f.to}` : '')

/** Which of the filters that are set does this report not follow? Said in the row, so nobody reads the wrong shop's figures. */
export function notFollowed(e: LibraryEntry, f: { shop: boolean }): string | null {
  return f.shop && !e.shop && e.area !== 'Made by Aria' ? 'All shops together' : null
}

/** A file a spreadsheet opens. A cell that starts like a formula is made plain text, so opening the file cannot run anything. */
export function sectionsCsv(title: string, label: string, sections: Array<{ title: string; columns: string[]; rows: Array<Array<string | number>>; total_row?: Array<string | number> }>, note: string | null): string {
  const q = (v: string | number) => { const s = String(v), x = /^[=+\-@\t\r]/.test(s) && !/^-?\$?[\d,]+(\.\d+)?%?$/.test(s) ? "'" + s : s; return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x }
  const lines = [[title, label], ...sections.flatMap(s => [[], [s.title], s.columns, ...s.rows, ...(s.total_row ? [s.total_row] : [])]), ...(note ? [[], [note]] : [])]
  return lines.map(l => l.map(q).join(',')).join('\n')
}
