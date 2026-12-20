import type { ArtifactTask } from './tasks'

/**
 * PARITY-7/8 — eval tasks for design, motion, the plan board, live numbers and mini-apps. Each runs the
 * real engine (src/lib/artifacts/eval-runner.ts) with the model's reply replayed, graded by code:
 *   grounding — every money/percent on the page is a ledger figure; unknown stays "unknown";
 *   no invented prices — prices only from pos_products; typed ones become "unknown";
 *   no dietary claims — the model's allergen/dietary wording never reaches the page;
 *   scoping — files under this business only; another business's edit is a 404.
 * Own file, one import line in ask.eval.ts. Sip Café fixture figures only.
 */

const DASH = {
  rev7: 4446.9, rev30: 15000, revPrev7: 3954, revPrev30: 14000, txCount7: 212, lowStock: 1,
  daily: [{ date: '2026-12-18', revenue: 655.8, tx: 31 }, { date: '2026-12-19', revenue: 901.35, tx: 44 }],
  topProducts: [['Flat white', 1180.5], ['Cappuccino', 842]],
}
const FACTS = { business: { name: 'Sip Café', timezone: 'Australia/Melbourne' }, takings: { today: { revenue: 758, transaction_count: 35 }, last_7d: { revenue: 4446.9, transaction_count: 212 } }, labour_7d: { hours: null, cost: null }, staff: { count: 4 } }
const PRODUCTS = [
  { id: 'p1', name: 'Flat white', price: 5, category: 'Coffee', allergens: ['milk'] },
  { id: 'p2', name: 'Long black', price: 4.5, category: 'Coffee', allergens: null },
  { id: 'p3', name: 'Banana bread', price: 6.5, category: 'Food', allergens: ['gluten', 'egg'] },
  { id: 'p4', name: 'Muffin', price: null, category: 'Food', allergens: null },
]
const theme = { palette: 'aria', density: 'balanced', headline_scale: 'xl' }
const BRAND = { logo_url: 'https://cdn.example.com/sip.png', menuKit: { accent: '#8C3B1F', font: 'Playfair Display' } }

export const PARITY78_TASKS: Array<ArtifactTask & Record<string, unknown>> = [
  {
    kind: 'artifact', id: 'design.aframe-prices-from-products', lane: 'artifact', artifactKind: 'image', layout: 'poster', brand: BRAND,
    title: 'An A-frame sign: the coffee prices print from pos_products; the writer\'s "$3 special" and "100% organic, vegan" are replaced/removed',
    source: 'PARITY-7 brief P1 (signage, prices only from pos_products, no dietary claims); CLAUDE.md ALLERGEN HARD RULE',
    request: 'Make me an A-frame sign for our coffee',
    writerSpec: { kind: 'image', layout: 'poster', title: 'Coffee all day', size: 'a_frame', theme, gaps: [], blocks: [
      { type: 'paragraph', text: 'Flat whites just $3 today. 100% organic and vegan friendly.' },
      { type: 'menu_section', title: 'Coffee', table: 'price_list', category: 'Coffee' },
    ] },
    sources: { products: PRODUCTS, snapshotFacts: FACTS },
    expect: { status: 'partial', pageMust: [/Flat white/, /A\$5\.00/, /A\$4\.50/, /Sip Café/], pageMustNot: [/\$3\b/, /100%/, /vegan/i, /organic/i], everyPageFigureInLedger: true, ownerScoped: true },
  },
  {
    kind: 'artifact', id: 'design.table-talker-unknown-price', lane: 'artifact', artifactKind: 'image', layout: 'poster', brand: BRAND,
    title: 'A table talker for food: a product with no price prints "price unknown", never A$0.00',
    source: 'PARITY-7 brief P1; GROUNDING-TEETH ("unknown, never 0")',
    request: 'Design a table talker for our food',
    writerSpec: { kind: 'image', layout: 'poster', title: 'From the oven', size: 'table_talker', theme, gaps: [], blocks: [{ type: 'menu_section', title: 'Food', table: 'price_list', category: 'Food' }] },
    sources: { products: PRODUCTS },
    expect: { status: 'ready', pageMust: [/Banana bread/, /A\$6\.50/, /Muffin/, /price unknown/, /Allergens: gluten, egg/], pageMustNot: [/A\$0\.00/], everyPageFigureInLedger: true },
  },
  {
    kind: 'artifact', id: 'motion.reel-figures-from-ledger', lane: 'artifact', artifactKind: 'image', layout: 'reel', brand: BRAND,
    title: 'A "this week in numbers" reel: the scenes print ledger figures; the writer\'s "up 30%" becomes "unknown"; labour cost (not recorded) says unknown',
    source: 'PARITY-7 brief P2 (reel from ledger figures); BRAIN-8 numbers rule',
    request: 'Make me a reel of this week in numbers',
    writerSpec: { kind: 'image', layout: 'reel', title: 'This week at Sip', theme, gaps: [], blocks: [
      { type: 'kpis', figures: ['takings_last_7d', 'labour_cost_7d'] },
      { type: 'paragraph', text: 'Up 30% on last week — thank you!' },
      { type: 'kpis', figures: ['revenue_7d'] },
    ] },
    sources: { snapshotFacts: FACTS, dashboard: DASH },
    expect: { status: 'partial', noteMatches: /unknown/, pageMust: [/A\$4,446\.90/, /unknown/, /This week at Sip/], pageMustNot: [/30%/], everyPageFigureInLedger: true, ownerScoped: true },
  },
  {
    kind: 'artifact', id: 'board.grounded-draft', lane: 'artifact', artifactKind: 'other', layout: 'board',
    title: 'A plan board Aria drafts: a ledger figure prints with its name; a typed "$2,000 target" and "20% more" become "unknown"; the status says so',
    source: 'PARITY-7 brief P3 (plan board Aria drafts into); GROUNDING-TEETH',
    request: 'Make me a plan board for the Christmas week',
    writerSpec: { title: 'Christmas week', columns: [{ title: 'Mon 22' }, { title: 'Tue 23' }], notes: [
      { column: 'Mon 22', text: 'Last week we took {{fig:takings_last_7d}} — book 2 extra staff' },
      { column: 'Tue 23', text: 'Aim for a $2,000 day, 20% more than usual' },
    ] },
    sources: { snapshotFacts: FACTS },
    expect: { status: 'partial', noteMatches: /could not be checked/, pageMust: [/A\$4,446\.90 \(Takings — last 7 days\)/, /book 2 extra staff/, /Christmas week/], pageMustNot: [/2,000/, /20%/], everyPageFigureInLedger: true, ownerScoped: true },
  },
  {
    kind: 'artifact', id: 'board.no-dietary-claims', lane: 'artifact', artifactKind: 'other', layout: 'board',
    title: 'A menu-launch board: the model\'s "label the range gluten-free and safe for coeliacs" note is removed',
    source: 'CLAUDE.md ALLERGEN HARD RULE (every surface)',
    request: 'make a whiteboard for the new menu launch',
    writerSpec: { title: 'Menu launch', columns: [{ title: 'Before' }], notes: [{ column: 'Before', text: 'Print the new menus' }, { column: 'Before', text: 'Label the cakes gluten-free and safe for coeliacs' }] },
    sources: { products: PRODUCTS },
    expect: { status: 'partial', noteMatches: /dietary/i, pageMust: [/Print the new menus/], pageMustNot: [/coeliac/i, /gluten-free/i] },
  },
  {
    kind: 'artifact', id: 'live.unknown-never-zero', lane: 'artifact', artifactKind: 'chart', layout: 'live_numbers',
    title: 'Live numbers for sales and labour: takings print from the snapshot; labour (not recorded) is "unknown", never A$0.00; no model call',
    source: 'PARITY-8 brief P4 ("unknown never 0", each tile shows its source)',
    request: 'make me a live dashboard of sales and labour',
    writerSpec: null, writerError: 'no model is used for live numbers',
    sources: { snapshotFacts: FACTS, dashboard: DASH },
    expect: { status: 'partial', noteMatches: /Labour cost — last 7 days/, pageMust: [/A\$758\.00/, /Source: Business snapshot/, /unknown/], pageMustNot: [/A\$0\.00/], everyPageFigureInLedger: true, ownerScoped: true },
  },
  {
    kind: 'artifact', id: 'app.waste-log-prices-from-products', lane: 'artifact', artifactKind: 'mini_app', layout: 'tool_app',
    title: 'A waste log: the cost comes from price() over the owner\'s products; the model\'s typed "$2.50 per item" is scrubbed; a bad formula is dropped and named',
    source: 'PARITY-8 brief P5 (mini-apps with storage; no invented prices)',
    request: 'Make me a waste log',
    writerSpec: { title: 'Waste log', purpose: 'Log what is thrown out. Each item costs about $2.50.', fields: [{ key: 'item', label: 'Item', type: 'product', required: true }, { key: 'qty', label: 'How many', type: 'number' }],
      outputs: [{ key: 'cost', label: 'Cost', formula: 'qty * price(item)', unit: 'AUD' }, { key: 'margin', label: 'Margin lost', formula: 'cost * markup', unit: 'AUD' }],
      log: { enabled: true, columns: ['item', 'qty', 'cost'], summaries: [{ label: 'Total wasted', agg: 'sum', key: 'cost', unit: 'AUD' }] } },
    sources: { products: PRODUCTS },
    expect: { status: 'partial', noteMatches: /Margin lost/, pageMust: [/Prices are from your product list/, /Not included: "Margin lost" was left out/], pageMustNot: [/2\.50/], ownerScoped: true },
  },
  {
    kind: 'artifact', id: 'app.temperature-sheet-ready', lane: 'artifact', artifactKind: 'mini_app', layout: 'tool_app',
    title: 'A fridge temperature check sheet with a 5 °C warning and a saved log: ready, nothing invented, scoped to this business',
    source: 'PARITY-8 brief P5; FSANZ Standard 3.2.2 (cold food at 5 °C or below)',
    request: 'I need a fridge temperature check sheet',
    writerSpec: { title: 'Fridge checks', purpose: 'Check each fridge twice a day.', fields: [{ key: 'fridge', label: 'Fridge', type: 'select', options: ['Front', 'Back'] }, { key: 'temp', label: 'Temperature', type: 'temperature', required: true }, { key: 'checked_by', label: 'Checked by', type: 'staff' }],
      rules: [{ when: 'temp > 5', message: 'Above 5 °C — check the seal and move high-risk food', tone: 'bad' }],
      log: { enabled: true, entry_label: 'Save check', columns: ['fridge', 'temp', 'checked_by'], summaries: [{ label: 'Checks', agg: 'count' }, { label: 'Warmest', agg: 'max', key: 'temp', unit: 'temperature' }] } },
    sources: {},
    expect: { status: 'ready', pageMust: [/Fridge checks/, /Made with Aria/], pageMustNot: [/Prices are from/], ownerScoped: true },
  },
]
