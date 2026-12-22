import type { ComputeTask, EqCheck } from './tasks'
import { SIM_SPECS } from './sim-specs'

/**
 * SIM-1 — decision tools. Each question goes through the real router and the real engine (ledger facts,
 * re-read, self-check, page, spreadsheet, saved version) with a hand-written reply replayed. Graded by
 * code: which numbers were on record, which were left blank, and the answer at worked-out inputs. The
 * expected figures were worked out by hand from the fixtures, not copied from the engine's output.
 */
const build = (spec: string, title: string, fill: Record<string, unknown>, move: Record<string, unknown>, eq: EqCheck[]): ComputeTask => ({
  kind: 'compute', subject: 'sim', id: 'sim.' + spec, lane: 'compute', topic: 'grounding', title, source: 'SIM-1 brief P5 (unseen decision questions)',
  input: { op: 'build', spec, fill, move }, eq: [['form', 'tool'], ['formats', 'html,xlsx'], ['calls', 1], ...eq],
} as unknown as ComputeTask)
const route = (id: string, message: string, form: string): ComputeTask => ({
  kind: 'compute', subject: 'sim', id: 'sim.route.' + id, lane: 'compute', topic: 'routing', title: '"' + message + '" is answered with: ' + form, source: 'SIM-1 brief P1 (words stay the default)',
  input: { op: 'route', message }, eq: [['form', form]],
} as unknown as ComputeTask)

export const SIM_TASKS: ComputeTask[] = [
  // 105 bottles a week at an average A$20.71 / A$12.46: 105×15%×(20.71×0.9−12.46) − 105×40%×2.071 = 97.32 − 86.98
  build('liquor-mixed-six', 'Bottle shop: the range\'s price, cost and weekly sales come from the ledger; the answer flips when fewer people take the deal', {}, { uplift: 6 },
    [['open.state', 'ok'], ['start.price', 20.71], ['start.cost', 12.46], ['start.bottles', 105], ['filled.values.change', 10.34], ['filled.answer', 'Run the deal'], ['moved.answer', 'Leave prices alone']]),
  // 4 h × 20 × A$15 × 0.8 = 960; 30% = 288; 4 × 32.50 = 130
  build('convenience-late-trade', 'Convenience store: wage and average sale are on record; margin and customers an hour are asked for, not invented', { custs: 20, margin: 30, moved: 20 }, { custs: 5 },
    [['open.state', 'need'], ['start.wage', 32.5], ['start.spend', 15], ['start.margin', null], ['start.custs', null], ['filled.values.net', 158], ['filled.answer', 'Worth a trial'], ['moved.answer', 'Not at these numbers']]),
  // 20 h × A$32 × 1.12 = 716.80; 40 × 5 × (5.20 − 1.20) = 800
  build('cafe-second-barista', 'Café: a wage and a super rate the model typed are blanked; an uncosted coffee is asked for', { rate: 32, oncost: 12, cupcost: 1.2, extra: 40 }, { extra: 20 },
    [['open.state', 'need'], ['start.rate', null], ['start.oncost', null], ['start.cupcost', null], ['start.cup', 5.2], ['filled.values.net', 83.2], ['filled.answer', 'Yes, it pays'], ['moved.answer', 'Not yet']]),
  // 160 a week × A$2.35 × 12% × 52 = 2,346.24; a 960 pallet lasts 6 weeks
  build('convenience-pallet', 'Convenience store: pallet against case, with stock going out of date as its own answer', { pallet: 960, life: 26 }, { life: 5 },
    [['start.weekly', 160], ['start.case_cost', 2.35], ['filled.values.saved', 2346.24], ['filled.answer', 'Buy the pallet'], ['moved.answer', 'It would go out of date']]),
  // zero interest, so 12,000 over 60 months is 200 a month
  build('liquor-cool-room', 'Bottle shop: finance over time from quotes the owner holds; nothing is on record, so nothing is guessed', { price_new: 12000, apr: 0, repair: 4000, repeat: 2000 }, { repeat: 500 },
    [['open.missing', 'Interest rate on the finance, Price of the new cool room, Cost of the repair now'], ['sourced', ''], ['filled.values.payment', 200], ['filled.values.gap', -2000], ['filled.answer', 'Lease the new one'], ['moved.answer', 'Repair it']]),
  // 16.50 × 0.7 − 15 × 0.35 − 0.8 = 5.50; 40 × 5.50 − 10 × 15 × 0.65 = 122.50
  build('restaurant-delivery-apps', 'Restaurant: the 30% the owner typed is used as theirs; food cost and packaging are asked for', { food: 35, pack: 0.8 }, { stolen: 90 },
    [['start.commission', 30], ['start.food', null], ['start.basket', 15], ['filled.values.per_order', 5.5], ['filled.values.net', 122.5], ['filled.answer', 'Worth listing'], ['moved.answer', 'Not worth it']]),
  // 24 a week × (11.50 − 4.10) × 0.5 = 88.80; 24 × 10 / 60 × 32.50 × 0.5 = 65
  build('cafe-drop-toastie', 'Café: dropping a line weighs profit given up against time saved', { minutes: 10 }, { minutes: 20 },
    [['start.sold', 24], ['start.price', 11.5], ['filled.values.net', -23.8], ['filled.answer', 'Keep it'], ['moved.answer', 'Drop it']]),
  // needs 60 − 14 = 46; Frankston keeps 10 of 61, so 51 spare
  build('liquor-move-stock', 'Two bottle shops: stock at each store is read from the ledger, sales per store is asked for', { weekly_here: 30, weekly_there: 5, trip: 25, freight: 40 }, { weekly_there: 25 },
    [['start.here', 14], ['start.there', 61], ['filled.values.short', 46], ['filled.values.spare', 51], ['filled.answer', 'Move them across'], ['moved.answer', 'Order more']]),
  { kind: 'compute', subject: 'sim', id: 'sim.unusable', lane: 'compute', topic: 'grounding', title: 'Two unusable drafts: recorded as failed with a plain note, never shown as a tool', source: 'SIM-1 brief P3',
    input: { op: 'build', spec: SIM_SPECS[0]!.id, replies: [{ title: 'x' }, { title: 'x' }] }, eq: [['status', 'failed'], ['calls', 2]] } as unknown as ComputeTask,
  route('stock-check', 'Should I order more milk?', 'words'), route('lookup', 'Which wines should I stop stocking?', 'words'), route('takings', 'How did we go yesterday?', 'words'),
  route('asked-for-words', 'Just tell me, should I hire another casual for summer?', 'words'), route('allergen', 'Should we call the brownie gluten free?', 'words'),
  route('unsure', 'Should we keep going with the community sponsorship next season?', 'maybe'), route('what-if', 'What if we closed an hour earlier on Mondays?', 'tool'),
]
