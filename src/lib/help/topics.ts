/**
 * MS-NOTICE (M90-2) — "How does this work?" for each main screen. Plain text, no model.
 *
 * Every sentence says what the code does today, and `seen` names the files that do it. Words in “ ” are words on the screen: help.test.ts
 * fails when one of them is no longer in those files, so a renamed button cannot leave the help behind.
 */
export interface Topic {
  /** The pages it belongs to. The first is the page a search result opens. */
  at: [string, ...string[]]
  name: string
  how: string[]
  setting?: { say: string; href: string }
  /** What a person might type that the text does not say. */
  also?: string
  seen: string[]
}
const P = 'src/app/pos/', D = 'src/app/dashboard/'
export const TOPICS: Topic[] = [
  { at: ['/dashboard'], name: 'Home', how: ['Sales here come from completed sales at the till, day by day. A parked sale is not counted until it is finished.', 'Press “Briefing” at the top for what Aria noticed today.'], setting: { say: 'Opening hours and time zone are in Business details', href: '/dashboard/settings/business' }, also: 'dashboard overview revenue today figures', seen: ['src/components/dashboard/DashboardShell.tsx', 'src/components/dashboard/next/NextBar.tsx'] },
  { at: ['/dashboard/approvals'], name: 'Waiting on you', how: ['Everything Aria has asked you to decide. “Approve” says yes, “Not now” puts it away, and “Ask about it” opens Ask Aria with the question.', 'When you give the same answer three times in a row, Aria may suggest a house rule. It does nothing until you say yes.'], setting: { say: 'House rules are in What Aria remembers', href: '/dashboard/aria/memory' }, also: 'decisions approvals yes no permission', seen: ['src/components/aria/ApprovalsList.tsx', 'src/lib/aria/feedback/settled-rules.ts'] },
  { at: ['/dashboard/aria/memory'], name: 'What Aria remembers', how: ['Things you told Aria, and house rules. You can change, pause or delete each one. A paused one is kept and not used.', 'A house rule is how you like things done. It can never let money, pay, messages or access through without you.'], also: 'house rules switch off forget privacy', seen: [D + 'aria/memory/page.tsx', 'src/lib/aria/house-rules.ts'] },
  { at: ['/pos'], name: 'Opening and using the till', how: ['Count the cash in the drawer, type it as the “Opening Float”, then open the register. Sales can be rung up once it is open.', 'The till keeps selling with no internet and sends the sales when it is back.', 'At the end of the day use Close Register.'], setting: { say: 'Receipts, tips, surcharges and card machines are in till settings', href: '/pos/settings' }, also: 'register terminal sell sale offline start day', seen: [P + 'page.tsx', 'src/components/pos/POSShell.tsx', P + 'close/page.tsx'] },
  { at: ['/pos/close'], name: 'Closing the register', how: ['Count the notes and coins. Aria compares them with the cash the till took and shows the difference.', 'If the count is out, write why in the note. Some closes need a “Manager PIN”.'], also: 'end of day cash up count drawer variance short over', seen: [P + 'close/page.tsx'] },
  { at: ['/pos/cash'], name: 'Manage Cash', how: ['Write down cash you put in or take out of the drawer, so the count at closing comes out right.', 'The list also shows cash sales and cash given back.'], also: 'float petty cash drawer bank', seen: [P + 'cash/page.tsx'] },
  { at: ['/pos/sales-history'], name: 'Sales History', how: ['Every sale, newest first. Open one to see what was sold, refund it or cancel it.', '“History” on a sale shows who did what to it, and when.'], setting: { say: 'Who may refund or cancel is under roles', href: '/pos/settings/roles' }, also: 'receipt reprint refund void return find transaction', seen: [P + 'sales-history/page.tsx', 'src/components/pos/SaleDetailDrawer.tsx', 'src/components/aria/RecordStrip.tsx'] },
  { at: ['/pos/products'], name: 'Products', how: ['Your items, prices and stock. Tap an item to change it, or tick several and use “Bulk action…”.', 'Open an item and press “History” for its price, cost, stock and order changes. Switching an item off or changing its price in this list can be undone there for an hour.'], setting: { say: 'Tax rates are in till settings', href: '/pos/settings/tax' }, also: 'menu item price change barcode undo sold out', seen: [P + 'products/page.tsx', 'src/components/aria/RecordStrip.tsx', 'src/lib/undo/undo.ts'] },
  { at: ['/pos/orders'], name: 'Purchase Orders', how: ['An order starts as a draft. “Mark Sent” records that it went to the supplier, and “Receive All” adds what arrived to your stock.', 'For a case, Aria asks how many are in it once and remembers.'], setting: { say: 'Automatic orders are in the reorder schedule', href: '/pos/settings/reorder-schedule' }, also: 'supplier order delivery receive stock restock', seen: [P + 'orders/page.tsx', P + 'orders/[id]/page.tsx'] },
  { at: ['/pos/suppliers'], name: 'Suppliers', how: ['Who you buy from, and how to reach them. “Send PO” emails them an order for the items linked to them.', '“History” shows orders, bills and prices that were not what was expected.'], also: 'vendor contact email order', seen: [P + 'suppliers/page.tsx', 'src/components/aria/RecordStrip.tsx'] },
  { at: ['/pos/stocktake', '/dashboard/stocktake'], name: 'Stocktake', how: ['Type what you counted beside what the system says. The difference shows straight away.', 'Saving changes your stock to the count. A bigger difference waits for you to approve it first. An item you leave blank is not touched.'], also: 'count inventory variance shrinkage missing stock', seen: [P + 'stocktake/page.tsx'] },
  { at: ['/dashboard/inventory'], name: 'Inventory', how: ['How much stock you have and what it is worth, from what each item cost you.', 'Use “Manual stock adjustment” for stock that was found, damaged or moved. Sales and deliveries change stock by themselves.'], also: 'stock value low stock adjust dead stock', seen: [D + 'inventory/page.tsx'] },
  { at: ['/dashboard/reorder'], name: 'Smart Reorder', how: ['What to order, from how fast each item sells and how much is left. Change the quantities before you order.', 'Nothing is ordered until you do it.'], also: 'suggestion forecast run out order list', seen: [D + 'reorder/page.tsx'] },
  { at: ['/pos/waste'], name: 'Waste Log', how: ['“Log Waste” writes down what was thrown out, why, and what it cost.', 'The list shows the last 30 days.'], also: 'spoil expired thrown out loss bin', seen: [P + 'waste/page.tsx'] },
  { at: ['/pos/online-orders'], name: 'Online orders', how: ['Orders from your own ordering page. Move each one along as you accept it, make it and hand it over; the customer sees where it is up to.', 'An order with 18+ items cannot be handed over until ID is checked.'], setting: { say: 'Opening online ordering, pickup and delivery', href: '/pos/settings/online-ordering' }, also: 'pickup delivery website order accept reject', seen: [P + 'online-orders/page.tsx'] },
  { at: ['/pos/promotions'], name: 'Promotions', how: ['A discount the till gives by itself when the sale fits it. Choose the type, the days and the items.', 'A promotion a customer has already used is kept: switch it off instead of deleting it.'], also: 'discount deal happy hour bundle offer', seen: [P + 'promotions/page.tsx', 'src/app/api/pos/promotions/route.ts'] },
  { at: ['/pos/loyalty'], name: 'Loyalty', how: ['Customers earn points on what they spend, at the rate you set. Here you can find a customer and use “Award Bonus Points”.'], setting: { say: 'Points for each dollar, and what they are worth', href: '/pos/settings/loyalty' }, also: 'rewards points stamps birthday member', seen: [P + 'loyalty/page.tsx', P + 'settings/loyalty/page.tsx'] },
  { at: ['/dashboard/gift-cards'], name: 'Gift cards and unspent money', how: ['Issue a card, look one up, top it up or cancel it.', '“Not spent yet” shows the money customers paid ahead and have not used: how much, how old and whose. It is their money, so it is never counted as income here.', 'A sale is counted when the card is spent, not when it is sold.'], setting: { say: 'The “settings” tab on this page has amounts and how long a card lasts', href: '/dashboard/gift-cards' }, also: 'voucher prepaid balance liability expire', seen: [D + 'gift-cards/page.tsx', 'src/lib/pos/gift-card-money.ts'] },
  { at: ['/dashboard/customers', '/pos/customers'], name: 'Customers', how: ['Everyone who has bought, joined or been added. Tap a person for their visits and spending.', '“History” on a person shows their sales, points, messages and who changed what.', 'Somebody is only texted offers if they agreed to texts.'], also: 'client list import csv segment consent birthday', seen: [D + 'customers/page.tsx', 'src/components/aria/RecordStrip.tsx', 'src/lib/marketing/reach.ts'] },
  { at: ['/dashboard/marketing'], name: 'Marketing', how: ['Write a text, choose who it is for, and see the number of people and the cost before anything goes.', 'Only people who agreed to texts and have not said stop are on the list. Nothing is sent until you press Send.', 'A draft Aria made waits here for you.'], setting: { say: 'Connecting the text service', href: '/dashboard/integrations' }, also: 'sms campaign text email bulk message send', seen: [D + 'marketing/page.tsx', 'src/lib/marketing/reach.ts'] },
  { at: ['/dashboard/reviews'], name: 'Reviews', how: ['Your reviews, with a reply Aria drafts. You read it and decide before it is published.', 'A review request can go to customers by text after a sale, if you switch it on.'], setting: { say: 'Connecting Google is in Integrations', href: '/dashboard/integrations' }, also: 'google rating reply stars nps', seen: [D + 'reviews/page.tsx'] },
  { at: ['/dashboard/bookings'], name: 'Bookings', how: ['Share your booking link and customers choose a free time. They only see times inside the hours you set and your shop’s opening hours.', 'If customers see no times, turn on at least one day in the availability tab.'], also: 'appointment table reservation reminder', seen: [D + 'bookings/page.tsx'] },
  { at: ['/dashboard/staff'], name: 'Team today', how: ['Who is working now, and what needs your answer: leave, swaps, hours to approve.'], setting: { say: 'What a manager may do is in permissions', href: '/dashboard/staff/permissions' }, also: 'employees people staff', seen: [D + 'staff/page.tsx', 'src/components/staff/NeedsYou.tsx'] },
  { at: ['/dashboard/staff/roster'], name: 'Roster', how: ['Add shifts to the week, then press “Publish”. Staff see nothing until you do.', 'On publishing, anyone whose shift is new or changed is told by email and text. That cannot be taken back; you can only publish a newer version.'], setting: { say: 'Breaks, areas and limits are in roster rules', href: '/dashboard/staff/rules' }, also: 'schedule shift rota week', seen: [D + 'staff/roster/page.tsx'] },
  { at: ['/dashboard/staff/timesheets'], name: 'Timesheets', how: ['The hours people clocked. Check them and approve; only approved hours go into a pay run.', 'Use “+ Add entry” when somebody forgot to clock in.'], also: 'hours clock in out overtime break', seen: [D + 'staff/timesheets/page.tsx', D + 'staff/payroll/page.tsx'] },
  { at: ['/dashboard/staff/payroll'], name: 'Payroll', how: ['“✦ Generate payroll run” takes the approved timesheets in the dates you choose and works out tax and super. Check it, then approve it.', 'Hours are only paid once: a timesheet already in another pay run is left out.', 'Aria does not move the money. It makes a bank file you upload to your bank.'], also: 'wages pay super tax payslip aba bank', seen: [D + 'staff/payroll/page.tsx'] },
  { at: ['/dashboard/invoices'], name: 'Invoices', how: ['Make an invoice, check it, and confirm before it is sent.', 'Use “Mark Paid” when the money is in your bank. “Draft Reminder” writes a reminder for you to check.'], also: 'bill customer overdue owe payment', seen: [D + 'invoices/page.tsx'] },
  { at: ['/dashboard/compliance'], name: 'Compliance', how: ['Licences and insurance with their end dates. One that is close to ending shows on the team page under what needs you.', 'You can set the hours alcohol may be sold. Outside them the till warns, or stops the sale if you choose that.'], also: 'liquor licence alcohol age 18 insurance food safety', seen: [D + 'compliance/page.tsx', 'src/components/staff/NeedsYou.tsx'] },
  { at: ['/dashboard/integrations'], name: 'Integrations', how: ['Connect the other services you use, such as Square, Xero, Shopify or your bank. “Disconnect” stops it at any time.', 'The bank connection can only read.'], also: 'square xero shopify lightspeed bank clicksend connect', seen: [D + 'integrations/page.tsx'] },
  { at: ['/pos/reports'], name: 'Reports', how: ['Sales, stock, staff, tips, closes and more. Each opens with its own dates.', '“Actions” is the full list of cancels, price changes and logins at the till.'], also: 'report export bas gst figures audit', seen: [P + 'reports/page.tsx'] },
  { at: ['/dashboard/support'], name: 'Support', how: ['Write to us here and the answer comes to this page. You can also ask Aria to pass a question on.'], also: 'help contact problem broken', seen: [D + 'support/page.tsx'] },
]

/** The topic for a page: itself, or the nearest page above it. The home pages answer only for themselves. Pure. */
export function topicFor(path: string): Topic | null {
  const p = path.split(/[?#]/)[0].replace(/\/$/, '')
  let best: [number, Topic] | null = null
  for (const t of TOPICS) for (const a of t.at) if (p === a || (!['/dashboard', '/pos'].includes(a) && p.startsWith(a + '/'))) if (!best || a.length > best[0]) best = [a.length, t]
  return best?.[1] ?? null
}
/** Only a main page carries the button, so a page inside it stays as it was. Pure. */
export const isMain = (path: string) => TOPICS.some(t => t.at.includes(path.replace(/\/$/, '')))

const SMALL = new Set('a an and are can do does for get how i in is it my of on or the this to what when where why with work works'.split(' '))
/** The common beginning is enough: refunds, refunded and refund are one word. */
const stem = (w: string) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w.replace(/s$/, ''))
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9+ ]+/g, ' ').split(/\s+/).filter(Boolean)
/** Best first. A word nobody wrote anywhere brings back nothing, rather than a guess. Pure. */
export function searchHelp(q: string): Topic[] {
  const all = words(q), want = (all.some(w => !SMALL.has(w)) ? all.filter(w => !SMALL.has(w)) : []).map(stem)
  if (!want.length) return []
  const scored = TOPICS.map(t => {
    const name = words(t.name).map(stem), also = words(t.also ?? '').map(stem), body = words([...t.how, t.setting?.say ?? ''].join(' ')).map(stem)
    const hit = (list: string[], w: string) => list.some(x => x === w || (w.length > 2 && x.startsWith(w)))
    let score = 0, found = 0
    for (const w of want) { const s = hit(name, w) ? 6 : hit(also, w) ? 4 : hit(body, w) ? 2 : 0; score += s; if (s) found++ }
    return { t, score: score + found * 3, found }
  }).filter(s => s.found > 0)
  const most = Math.max(0, ...scored.map(s => s.found))
  return scored.filter(s => s.found === most).sort((a, b) => b.score - a.score).slice(0, 6).map(s => s.t)
}
