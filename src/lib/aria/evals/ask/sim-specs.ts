// SIM-1 — recorded replies for decision tools: questions Aria has no template for, from different trades.
//
// These specs were WRITTEN BY HAND in the writer's format (no model key in the build environment), so they
// test the engine — grounding, checks, repair, page, spreadsheet — and not how well a live model designs.

import type { DecisionSource, DecisionProduct } from '@/lib/artifacts/mini-app/decision-facts'

const product = (id: string, name: string, category: string, price: number | null, cost: number | null, units: number, o: Partial<DecisionProduct> = {}): DecisionProduct =>
  ({ id, name, category, price, cost, cost_source: cost === null ? 'unknown' : 'last_delivery', units, stock: [], per_case: null, ...o })
const WINDOW = { start: '2026-11-23', end: '2026-12-20', days: 28 }

export const CAFE: DecisionSource = { window: WINDOW, products: [
  product('c1', 'Flat White', 'Coffee', 5.2, null, 1680), product('c2', 'Ham and Cheese Toastie', 'Food', 11.5, 4.1, 96), product('c3', 'Banana Bread', 'Food', 6.5, 2.2, 210)] }
export const BOTTLE_SHOP: DecisionSource = { window: WINDOW, products: [
  product('l1', 'Hillside Shiraz 750ml', 'Wine', 22, 13.4, 240, { per_case: 6 }), product('l2', 'Coastal Pinot Gris 750ml', 'Wine', 19, 11.2, 180, { per_case: 6 }),
  product('l3', 'Pale Ale Slab 24', 'Beer', 58, 46.5, 320, { stock: [{ outlet: 'Seaford', on_hand: 14 }, { outlet: 'Frankston', on_hand: 61 }] })] }
export const CONVENIENCE: DecisionSource = { window: WINDOW, products: [
  product('v1', 'Cola 600ml', 'Drinks', 5, 2.35, 640, { per_case: 24 }), product('v2', 'Iced Coffee 500ml', 'Drinks', 5.5, null, 300, { per_case: 12 })] }

export const FACTS = {
  business: { name: 'Test Trader', timezone: 'Australia/Melbourne' },
  takings: { last_7d: { revenue: 13650, transaction_count: 910 }, last_28d: { revenue: 54600, transaction_count: 3640 } },
  labour_7d: { hours: 168, cost: 5460 }, staff: { count: 9 },
}
const NO_LABOUR = { ...FACTS, labour_7d: { hours: null, cost: null } }

export interface SimSpec { id: string; question: string; source: DecisionSource; facts: Record<string, unknown>; reply: Record<string, unknown> }
type Reply = Record<string, unknown>

const WINE: Reply = {
  title: 'Mixed six deal on wine', purpose: 'Works out the change in weekly gross profit from a mixed-six discount.',
  fields: [
    { key: 'price', label: 'Average wine price', type: 'money', role: 'record', from: 'category_price_wine', min: 8, max: 60 },
    { key: 'cost', label: 'Average wine cost', type: 'money', role: 'record', from: 'category_cost_wine', min: 4, max: 45 },
    { key: 'bottles', label: 'Bottles sold a week now', type: 'number', role: 'record', from: 'category_weekly_wine', min: 0, max: 400 },
    { key: 'off', label: 'Discount on a mixed six', type: 'percent', role: 'lever', start: 10, min: 0, max: 30, step: 1 },
    { key: 'switchers', label: 'Bottles you would have sold anyway that get the discount', type: 'percent', role: 'assumption', start: 40, min: 0, max: 100, step: 5 },
    { key: 'uplift', label: 'Extra bottles the deal brings', type: 'percent', role: 'assumption', start: 15, min: 0, max: 80, step: 1 },
    { key: 'signage', label: 'Signs and promotion a week', type: 'money', role: 'record', optional: true, min: 0, max: 300 },
  ],
  outputs: [
    { key: 'now', label: 'Gross profit now', formula: 'bottles * (price - cost)', unit: 'AUD' },
    { key: 'deal_margin', label: 'Profit on a deal bottle', formula: 'price * (1 - off / 100) - cost', unit: 'AUD' },
    { key: 'given_away', label: 'Given away on bottles you would have sold', formula: 'bottles * switchers / 100 * price * off / 100', unit: 'AUD' },
    { key: 'won', label: 'Profit from the extra bottles', formula: 'bottles * uplift / 100 * deal_margin', unit: 'AUD' },
    { key: 'change', label: 'Change in weekly profit', formula: 'won - given_away - signage', unit: 'AUD' },
  ],
  primary: 'change',
  verdict: [
    { when: 'deal_margin <= 0', answer: 'Discount is too deep', text: 'Each deal bottle loses {{abs:deal_margin}}, so more sales only cost you more.', tone: 'bad' },
    { when: 'change > 0', answer: 'Run the deal', text: 'The extra bottles make {{won}} a week and the discount gives away {{given_away}}. That leaves you {{change}} a week better off.', tone: 'good' },
    { when: 'else', answer: 'Leave prices alone', text: 'The discount gives away {{given_away}} a week to people who would have bought anyway. You would be {{abs:change}} a week behind.', tone: 'bad' },
  ],
  scenarios: [
    { key: 'slow', label: 'Few takers', note: 'Mostly regulars use it', values: { uplift: 6, switchers: 50 } },
    { key: 'likely', label: 'Steady interest', values: { uplift: 15, switchers: 40 } },
    { key: 'busy', label: 'It takes off', values: { uplift: 45, switchers: 45 } },
  ],
  charts: [{ type: 'line', title: 'Weekly profit change as the deal brings more bottles', x: 'uplift', series: ['change'] }, { type: 'bars', title: 'Where the money goes', series: ['won', 'given_away'] }],
  breakeven: [{ label: 'Extra bottles needed to break even', field: 'uplift', output: 'change', target: '0' }],
  layout: [{ block: 'scenarios' }, { block: 'inputs', title: 'The deal', keys: ['off', 'uplift', 'switchers'] }, { block: 'chart', chart: 0 }, { block: 'breakeven' }, { block: 'changes' }, { block: 'inputs', title: 'Your wine now', keys: ['price', 'cost', 'bottles', 'signage'] }, { block: 'numbers', keys: ['now', 'won', 'given_away', 'change'] }, { block: 'chart', chart: 1 }, { block: 'compare' }],
  gaps: ['whether customers stock up now and buy less next week'],
}

const LATE: Reply = {
  title: 'Trading later on Friday and Saturday', purpose: 'Compares the profit from the extra hours with what they cost each week.',
  fields: [
    { key: 'hours', label: 'Extra hours a night', type: 'number', role: 'lever', start: 2, min: 0.5, max: 5, step: 0.5 },
    { key: 'nights', label: 'Nights a week', type: 'number', role: 'lever', start: 2, min: 1, max: 7, step: 1 },
    { key: 'custs', label: 'Customers in an extra hour', type: 'number', role: 'assumption', start: 14, min: 0, max: 60, step: 1 },
    { key: 'spend', label: 'Average sale', type: 'money', role: 'record', from: 'average_sale', min: 2, max: 60 },
    { key: 'margin', label: 'Gross margin on sales', type: 'percent', role: 'record', min: 5, max: 70 },
    { key: 'wage', label: 'Staff cost per hour', type: 'money', role: 'record', from: 'labour_cost_per_hour', min: 20, max: 80, help: 'Late nights usually cost more than your average hour. Check the penalty rate.' },
    { key: 'people', label: 'Staff on after hours', type: 'number', role: 'lever', start: 1, min: 1, max: 4, step: 1 },
    { key: 'overheads', label: 'Power and security per extra hour', type: 'money', role: 'record', optional: true, min: 0, max: 60 },
    { key: 'moved', label: 'Sales that only moved from earlier', type: 'percent', role: 'assumption', start: 20, min: 0, max: 100, step: 5 },
  ],
  outputs: [
    { key: 'week_hours', label: 'Extra hours a week', formula: 'hours * nights', unit: 'hours' },
    { key: 'new_sales', label: 'New sales a week', formula: 'week_hours * custs * spend * (1 - moved / 100)', unit: 'AUD' },
    { key: 'gross', label: 'Gross profit on them', formula: 'new_sales * margin / 100', unit: 'AUD' },
    { key: 'cost_week', label: 'Cost of the extra hours', formula: 'week_hours * (people * wage + overheads)', unit: 'AUD' },
    { key: 'net', label: 'Left over each week', formula: 'gross - cost_week', unit: 'AUD' },
  ],
  primary: 'net',
  verdict: [
    { when: 'net > 0 && gross > cost_week * 1.1', answer: 'Worth a trial', text: 'The extra hours make {{gross}} and cost {{cost_week}}, so {{net}} a week is left over.', tone: 'good' },
    { when: 'net > 0', answer: 'Only just', text: 'You would clear {{net}} a week. One quiet night wipes that out.', tone: 'warn' },
    { when: 'else', answer: 'Not at these numbers', text: 'The extra hours cost {{cost_week}} and make {{gross}}. You would be {{abs:net}} a week out of pocket.', tone: 'bad' },
  ],
  scenarios: [{ key: 'one', label: 'One hour later', values: { hours: 1 } }, { key: 'two', label: 'Two people on', note: 'Safer late at night', values: { people: 2 } }, { key: 'sat', label: 'Saturday only', values: { nights: 1 } }],
  charts: [{ type: 'line', title: 'Weekly result by how busy the extra hours are', x: 'custs', series: ['gross', 'cost_week'] }],
  breakeven: [{ label: 'Customers an hour to cover the cost', field: 'custs', output: 'net', target: '0' }],
  layout: [{ block: 'inputs', title: 'The plan', keys: ['hours', 'nights', 'people'] }, { block: 'inputs', title: 'What you expect', keys: ['custs', 'moved'] }, { block: 'inputs', title: 'Your numbers', keys: ['spend', 'margin', 'wage', 'overheads'] }, { block: 'numbers', keys: ['new_sales', 'gross', 'cost_week', 'net'] }, { block: 'chart', chart: 0 }, { block: 'breakeven' }, { block: 'changes' }, { block: 'scenarios' }, { block: 'compare' }],
  gaps: ['late-night safety and local trading rules'],
}

const BARISTA: Reply = {
  title: 'A second barista on weekday mornings', purpose: 'Works out how many extra coffees a morning pay for the shift.',
  fields: [
    { key: 'shift', label: 'Hours in the shift', type: 'number', role: 'lever', start: 4, min: 2, max: 8, step: 0.5 },
    { key: 'days', label: 'Mornings a week', type: 'number', role: 'lever', start: 5, min: 1, max: 5, step: 1 },
    { key: 'rate', label: 'Hourly pay for the new barista', type: 'money', role: 'record', min: 20, max: 60, start: 31.5 },
    { key: 'oncost', label: 'Super and on-costs', type: 'percent', role: 'record', min: 0, max: 30, start: 12 },
    { key: 'cup', label: 'Flat white price', type: 'money', role: 'record', from: 'price_flat_white', min: 3, max: 9 },
    { key: 'cupcost', label: 'Cost of a cup', type: 'money', role: 'record', from: 'cost_flat_white', min: 0.3, max: 4 },
    { key: 'extra', label: 'Extra coffees a morning', type: 'number', role: 'lever', start: 30, min: 0, max: 150, step: 1 },
    { key: 'cash', label: 'Cash you can put aside for this', type: 'money', role: 'record', optional: true, min: 0, max: 20000 },
  ],
  outputs: [
    { key: 'week_cost', label: 'Cost of the shift a week', formula: 'shift * days * rate * (1 + oncost / 100)', unit: 'AUD' },
    { key: 'week_gain', label: 'Profit from extra coffees', formula: 'extra * days * (cup - cupcost)', unit: 'AUD' },
    { key: 'net', label: 'Weekly result', formula: 'week_gain - week_cost', unit: 'AUD' },
    { key: 'runway', label: 'Weeks your cash would cover a shortfall', formula: 'if(net < 0, cash / max(1, 0 - net), 0)', unit: 'number', dp: 0 },
  ],
  primary: 'net',
  verdict: [
    { when: 'net >= 0', answer: 'Yes, it pays', text: 'The extra coffees bring in {{week_gain}} a week against {{week_cost}} for the shift.', tone: 'good' },
    { when: 'runway >= 12', answer: 'You can carry it', text: 'It runs {{abs:net}} a week behind, and your cash covers about {{runway}} weeks while trade builds.', tone: 'warn' },
    { when: 'else', answer: 'Not yet', text: 'The shift costs {{week_cost}} a week and the extra coffees bring {{week_gain}}.', tone: 'bad' },
  ],
  scenarios: [{ key: 'short', label: 'Rush only', values: { shift: 2.5 } }, { key: 'three', label: 'Three mornings', values: { days: 3 } }],
  charts: [{ type: 'line', title: 'Weekly result by extra coffees a morning', x: 'extra', series: ['net'] }],
  breakeven: [{ label: 'Extra coffees a morning to pay for the shift', field: 'extra', output: 'net', target: '0' }],
  layout: [], gaps: [],
}

const PALLET: Reply = {
  title: 'Cola by the pallet', purpose: 'Compares a year of buying by the pallet with buying by the case.',
  fields: [
    { key: 'case_cost', label: 'Cost per bottle by the case', type: 'money', role: 'record', from: 'cost_cola_600ml', min: 0.5, max: 6 },
    { key: 'weekly', label: 'Bottles sold a week', type: 'number', role: 'record', from: 'weekly_cola_600ml', min: 0, max: 600 },
    { key: 'cut', label: 'Pallet price is lower by', type: 'percent', role: 'lever', start: 12, min: 0, max: 40, step: 0.5 },
    { key: 'pallet', label: 'Bottles on a pallet', type: 'number', role: 'record', min: 100, max: 4000 },
    { key: 'storage', label: 'Storage a week', type: 'money', role: 'record', optional: true, min: 0, max: 200 },
    { key: 'life', label: 'Weeks until best before', type: 'number', role: 'record', min: 4, max: 60 },
  ],
  outputs: [
    { key: 'last_weeks', label: 'Weeks a pallet lasts', formula: 'if(weekly > 0, pallet / weekly, 1000)', unit: 'number', dp: 1 },
    { key: 'outlay', label: 'Cash tied up in a pallet', formula: 'pallet * case_cost * (1 - cut / 100)', unit: 'AUD' },
    { key: 'waste', label: 'Bottles past date per pallet', formula: 'max(0, pallet - weekly * life)', unit: 'number', dp: 0 },
    { key: 'saved', label: 'Saving a year after storage and waste', formula: '(weekly * case_cost * cut / 100 - storage) * 52 - if(last_weeks > 0, 52 / last_weeks, 0) * waste * case_cost', unit: 'AUD' },
  ],
  primary: 'saved',
  verdict: [
    { when: 'last_weeks > life', answer: 'It would go out of date', text: 'A pallet lasts {{last_weeks}} weeks at your sales and the stock is good for {{life}}.', tone: 'bad' },
    { when: 'saved > 0', answer: 'Buy the pallet', text: 'You would save {{saved}} a year, with {{outlay}} tied up in each pallet.', tone: 'good' },
    { when: 'else', answer: 'Stay with cases', text: 'After storage the pallet costs you {{abs:saved}} a year more.', tone: 'bad' },
  ],
  scenarios: [{ key: 'thin', label: 'Small saving', values: { cut: 5 } }, { key: 'big', label: 'Strong deal', values: { cut: 20 } }],
  charts: [{ type: 'line', title: 'Yearly saving by pallet discount', x: 'cut', series: ['saved'] }],
  breakeven: [{ label: 'Discount needed to be worth it', field: 'cut', output: 'saved', target: '0' }],
  layout: [{ block: 'text', text: 'Fill in the pallet size and shelf life from the supplier quote.' }], gaps: ['whether you have the floor space'],
}

const COOLROOM: Reply = {
  title: 'Cool room: lease a new one or repair', purpose: 'Compares the total cost of each option over the years you choose.',
  fields: [
    { key: 'years', label: 'Years to compare', type: 'number', role: 'lever', start: 5, min: 1, max: 10, step: 1 },
    { key: 'price_new', label: 'Price of the new cool room', type: 'money', role: 'record', min: 2000, max: 80000 },
    { key: 'apr', label: 'Interest rate on the finance', type: 'percent', role: 'record', min: 0, max: 25 },
    { key: 'repair', label: 'Cost of the repair now', type: 'money', role: 'record', min: 0, max: 30000 },
    { key: 'repeat', label: 'More repairs each year', type: 'money', role: 'record', optional: true, min: 0, max: 10000 },
    { key: 'power', label: 'Power the new one saves a month', type: 'money', role: 'record', optional: true, min: 0, max: 1000 },
  ],
  outputs: [
    { key: 'months', label: 'Months compared', formula: 'years * 12', unit: 'number', dp: 0 },
    { key: 'payment', label: 'Finance payment a month', formula: 'if(apr > 0, price_new * apr / 100 / 12 / (1 - pow(1 + apr / 100 / 12, 0 - months)), price_new / months)', unit: 'AUD' },
    { key: 'new_total', label: 'New: total cost', formula: 'payment * months - power * months', unit: 'AUD' },
    { key: 'old_total', label: 'Repair: total cost', formula: 'repair + repeat * years', unit: 'AUD' },
    { key: 'gap', label: 'New costs more by', formula: 'new_total - old_total', unit: 'AUD' },
  ],
  primary: 'gap',
  verdict: [
    { when: 'gap < 0', answer: 'Lease the new one', text: 'Over {{years}} years the new cool room costs {{new_total}} and repairing costs {{old_total}}.', tone: 'good' },
    { when: 'else', answer: 'Repair it', text: 'Over {{years}} years repairing costs {{old_total}} against {{new_total}} for the new one.', tone: 'neutral' },
  ],
  scenarios: [{ key: 'short', label: 'Short lease', values: { years: 3 } }, { key: 'long', label: 'Long lease', values: { years: 8 } }],
  charts: [{ type: 'bars', title: 'Total cost of each option', series: ['new_total', 'old_total'] }],
  breakeven: [{ label: 'Repair bill at which they cost the same', field: 'repair', output: 'gap', target: '0' }],
  layout: [], gaps: ['stock you would lose if the old one fails'],
}

const APPS: Reply = {
  title: 'Taking orders through delivery apps', purpose: 'Works out the weekly profit from app orders after commission.',
  fields: [
    { key: 'orders', label: 'App orders a week', type: 'number', role: 'lever', start: 40, min: 0, max: 300, step: 5 },
    { key: 'basket', label: 'Average order', type: 'money', role: 'record', from: 'average_sale', min: 5, max: 120 },
    { key: 'markup', label: 'Mark-up on app prices', type: 'percent', role: 'lever', start: 10, min: 0, max: 40, step: 1 },
    { key: 'commission', label: 'App commission', type: 'percent', role: 'record', start: 30, min: 0, max: 45, step: 1 },
    { key: 'food', label: 'Food cost', type: 'percent', role: 'record', min: 10, max: 60 },
    { key: 'pack', label: 'Packaging per order', type: 'money', role: 'record', min: 0, max: 5 },
    { key: 'stolen', label: 'Orders that would have come in anyway', type: 'percent', role: 'assumption', start: 25, min: 0, max: 100, step: 5 },
  ],
  outputs: [
    { key: 'app_price', label: 'App order value', formula: 'basket * (1 + markup / 100)', unit: 'AUD' },
    { key: 'per_order', label: 'Profit on an app order', formula: 'app_price * (1 - commission / 100) - basket * food / 100 - pack', unit: 'AUD' },
    { key: 'lost', label: 'Profit given up on orders that moved to the app', formula: 'orders * stolen / 100 * basket * (1 - food / 100)', unit: 'AUD' },
    { key: 'net', label: 'Weekly profit from the apps', formula: 'orders * per_order - lost', unit: 'AUD' },
  ],
  primary: 'net',
  verdict: [
    { when: 'per_order <= 0', answer: 'You lose on every order', text: 'Commission, food and packaging take more than the order is worth.', tone: 'bad' },
    { when: 'net > 0', answer: 'Worth listing', text: 'Each app order makes {{per_order}}. After orders that only moved across, you gain {{net}} a week.', tone: 'good' },
    { when: 'else', answer: 'Not worth it', text: 'Too many orders only move across from your own counter: you would be {{abs:net}} a week behind.', tone: 'bad' },
  ],
  scenarios: [{ key: 'flat', label: 'Same prices as in store', values: { markup: 0 } }, { key: 'cover', label: 'Mark-up covers commission', values: { markup: 40 } }],
  charts: [{ type: 'line', title: 'Weekly profit by app mark-up', x: 'markup', series: ['net'] }], breakeven: [{ label: 'Mark-up to break even', field: 'markup', output: 'net', target: '0' }], layout: [], gaps: [],
}

const TOASTIE: Reply = {
  title: 'Dropping the toastie', purpose: 'Works out the weekly change in profit from taking it off the menu.',
  fields: [
    { key: 'price', label: 'Toastie price', type: 'money', role: 'record', from: 'price_ham_and_cheese_toastie', min: 4, max: 25 },
    { key: 'cost', label: 'Ingredient cost', type: 'money', role: 'record', from: 'cost_ham_and_cheese_toastie', min: 1, max: 15 },
    { key: 'sold', label: 'Sold a week', type: 'number', role: 'record', from: 'weekly_ham_and_cheese_toastie', min: 0, max: 200 },
    { key: 'swap', label: 'Buyers who would pick something else', type: 'percent', role: 'assumption', start: 50, min: 0, max: 100, step: 5 },
    { key: 'minutes', label: 'Minutes to make one', type: 'number', role: 'record', min: 1, max: 20 },
    { key: 'wage', label: 'Labour cost per hour', type: 'money', role: 'record', from: 'labour_cost_per_hour', min: 20, max: 70 },
    { key: 'freed', label: 'Freed time you would really save in wages', type: 'percent', role: 'assumption', start: 50, min: 0, max: 100, step: 5 },
  ],
  outputs: [
    { key: 'given_up', label: 'Profit you would give up', formula: 'sold * (price - cost) * (1 - swap / 100)', unit: 'AUD' },
    { key: 'time_saved', label: 'Wages saved', formula: 'sold * minutes / 60 * wage * freed / 100', unit: 'AUD' },
    { key: 'net', label: 'Weekly change if you drop it', formula: 'time_saved - given_up', unit: 'AUD' },
  ],
  primary: 'net',
  verdict: [
    { when: 'net > 0', answer: 'Drop it', text: 'You save {{time_saved}} in wages and give up {{given_up}}, so you are {{net}} a week ahead.', tone: 'good' },
    { when: 'else', answer: 'Keep it', text: 'It still earns more than the time it takes: dropping it leaves you {{abs:net}} a week behind.', tone: 'neutral' },
  ],
  scenarios: [{ key: 'loyal', label: 'They come for the toastie', values: { swap: 10 } }, { key: 'easy', label: 'They happily switch', values: { swap: 85 } }],
  charts: [{ type: 'bars', title: 'What you save against what you give up', series: ['time_saved', 'given_up'] }], breakeven: [], layout: [], gaps: [],
}

const SHIFT_STOCK: Reply = {
  title: 'Move slabs across or order more', purpose: 'Compares the cost of covering the next few weeks each way.',
  fields: [
    { key: 'here', label: 'Slabs at Seaford', type: 'number', role: 'record', from: 'stock_pale_ale_slab_24_seaford', min: 0, max: 200 },
    { key: 'there', label: 'Slabs at Frankston', type: 'number', role: 'record', from: 'stock_pale_ale_slab_24_frankston', min: 0, max: 200 },
    { key: 'weekly_here', label: 'Slabs Seaford sells a week', type: 'number', role: 'record', min: 0, max: 150 },
    { key: 'weekly_there', label: 'Slabs Frankston sells a week', type: 'number', role: 'record', min: 0, max: 150 },
    { key: 'weeks', label: 'Weeks to cover', type: 'number', role: 'lever', start: 2, min: 1, max: 6, step: 1 },
    { key: 'trip', label: 'Cost of the trip', type: 'money', role: 'record', min: 0, max: 200 },
    { key: 'freight', label: 'Supplier delivery fee', type: 'money', role: 'record', optional: true, min: 0, max: 200 },
  ],
  outputs: [
    { key: 'short', label: 'Seaford is short by', formula: 'max(0, ceil(weekly_here * weeks - here))', unit: 'number', dp: 0 },
    { key: 'spare', label: 'Frankston can spare', formula: 'max(0, floor(there - weekly_there * weeks))', unit: 'number', dp: 0 },
    { key: 'moved', label: 'Slabs to move', formula: 'min(short, spare)', unit: 'number', dp: 0 },
    { key: 'to_order', label: 'Slabs still to order', formula: 'short - moved', unit: 'number', dp: 0 },
  ],
  primary: 'to_order',
  verdict: [
    { when: 'short == 0', answer: 'You have enough', text: 'Seaford already covers {{weeks}} weeks.', tone: 'good' },
    { when: 'spare >= short && trip <= freight', answer: 'Move them across', text: 'Frankston can spare {{spare}} and Seaford needs {{short}}, and the trip costs no more than a delivery.', tone: 'good' },
    { when: 'spare >= short', answer: 'Move, unless you order anyway', text: 'Frankston can spare enough. The trip costs {{trip}} against {{freight}} for a delivery.', tone: 'warn' },
    { when: 'else', answer: 'Order more', text: 'Moving {{moved}} across still leaves Seaford {{to_order}} short.', tone: 'warn' },
  ],
  scenarios: [{ key: 'week', label: 'Just this week', values: { weeks: 1 } }, { key: 'month', label: 'A month', values: { weeks: 4 } }],
  charts: [{ type: 'bars', title: 'What is needed and what is there', series: ['short', 'spare'] }], breakeven: [], layout: [], gaps: [],
}

export const SIM_SPECS: SimSpec[] = [
  { id: 'liquor-mixed-six', question: 'Is it worth running a mixed six discount on wine or should we leave prices alone?', source: BOTTLE_SHOP, facts: FACTS, reply: WINE },
  { id: 'convenience-late-trade', question: 'Would it pay off to stay open until midnight on Fridays and Saturdays?', source: CONVENIENCE, facts: FACTS, reply: LATE },
  { id: 'cafe-second-barista', question: 'Could we afford a second barista to speed up flat whites on weekday mornings?', source: CAFE, facts: NO_LABOUR, reply: BARISTA },
  { id: 'convenience-pallet', question: 'Should I buy cola by the pallet rather than by the case?', source: CONVENIENCE, facts: FACTS, reply: PALLET },
  { id: 'liquor-cool-room', question: 'Are we better off leasing a new cool room or repairing the old one?', source: BOTTLE_SHOP, facts: FACTS, reply: COOLROOM },
  { id: 'restaurant-delivery-apps', question: 'Does it make sense to list on the delivery apps if they take 30% commission?', source: CAFE, facts: FACTS, reply: APPS },
  { id: 'cafe-drop-toastie', question: 'Thinking about whether we should stop selling the ham and cheese toastie', source: CAFE, facts: FACTS, reply: TOASTIE },
  { id: 'liquor-move-stock', question: 'Should I shift some pale ale slabs from Frankston to Seaford or order more?', source: BOTTLE_SHOP, facts: FACTS, reply: SHIFT_STOCK },
]
