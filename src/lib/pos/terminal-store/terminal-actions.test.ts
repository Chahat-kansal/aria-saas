/**
 * M22 POS-STORE — proof that moving the terminal's 60 inline `fetch(` calls into typed actions
 * changed nothing on the wire, and that a sale still never waits for the network.
 *
 *  1. CONTRACT — each pre-M22 `fetch(...)` expression (fixture, copied from the page) and the
 *     `terminalActions.x(...)` expression that replaced it are EVALUATED with the same variables;
 *     the URL, method, headers and exact body bytes must match.
 *  2. TIMING — an action returns the very promise fetch returned: no extra tick, no reordering.
 *  3. SALE PATH — processSale(), taken from the page as it is now, run against a server that never
 *     answers: receipt shown, cart cleared, till unlocked, and only then the sale is sent.
 *
 * The full old-page/new-page replay (real components, real clicks) is
 * `node scripts/pos/terminal-replay.mjs --base=<ref>`.
 */
import { alcoholStop, rememberAlcoholHours } from '@/lib/licence/alcohol';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { paysFor } from '@/lib/loyalty/point-rewards';
import { readFileSync } from 'fs';
import path from 'path';
import ts from 'typescript';
import { terminalActions } from './actions';
import { createUnsavedSales, UNSAVED_PREFIX } from '@/lib/pos/unsaved-sales';
import { alreadyPaid, billOf, withBillLines } from '@/lib/pos/bill-cart';
import baseline from './__fixtures__/terminal-fetch-baseline.json';

const PAGE = readFileSync(path.resolve(__dirname, '../../../app/pos/(fullscreen)/terminal/page.tsx'), 'utf8');
const sf = ts.createSourceFile('page.tsx', PAGE, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const requestCalls: string[] = [];
let rawFetches = 0;
(function visit(n: ts.Node) {
  if (ts.isCallExpression(n)) {
    const callee = n.expression.getText();
    if (callee === 'fetch') { rawFetches++; requestCalls.push(n.getText()); }
    if (/^terminalActions\.\w+$/.test(callee)) requestCalls.push(n.getText());
  }
  ts.forEachChild(n, visit);
})(sf);

/**
 * TILL-FIX-1 changed the till on purpose. The rail stays; what moved or changed is named here:
 *  - sendSale moved out of processSale into the unsaved-sales sender (same call, same bytes);
 *  - setAvailability is a request the old till did not have;
 *  - setProductPrice used to be sent without the product's id in the URL and was always refused (400);
 *  - redeemLoyalty also names the reward rule, so the server takes the rule's own price;
 *  - loadAccounts (MS-BOOK) is asked only in a shop with trade accounts;
 *  - emailReceipt goes to the customer of the sale, not to the (already cleared) current customer.
 */
const ADDED = ['setAvailability', 'recordShares', 'writeDown', 'loadRegisterAgain', 'loadCustomerPrices', 'loadAccounts'];
{
  const at = (re: RegExp) => requestCalls.findIndex(c => re.test(c));
  const after = at(/^terminalActions\.loadSale\(/) + 1;
  if (requestCalls[after] === 'terminalActions.loadProducts()') requestCalls.splice(after, 1); // POS-1: stock is read again after a refund
  for (const name of ADDED) requestCalls.splice(at(new RegExp(`^terminalActions\\.${name}\\(`)), 1);
  const [sale] = requestCalls.splice(at(/^terminalActions\.sendSale\(/), 1);
  // M62: the register is opened and closed through register-outbox.ts, which adds the id and the moment (register-offline.test.ts).
  // What the PAGE hands it is compared with what it used to send.
  requestCalls.splice(at(/^terminalActions\.openRegister\(/), 1); requestCalls.splice(at(/^terminalActions\.closeRegister\(/), 1);
  const handed = (what: 'open' | 'close') => { const m = new RegExp(`registerRef\\.current!\\.${what}\\((\\{.*\\})\\);`).exec(PAGE); if (!m) throw new Error('the page no longer hands over: ' + what); return m[1]; };
  const slot = (re: RegExp) => baseline.calls.findIndex(c => re.test(c));
  requestCalls.splice(slot(/'\/api\/pos\/sessions', \{ method: 'POST'/), 0, `terminalActions.openRegister(${handed('open')})`);
  requestCalls.splice(slot(/closing_float/), 0, `terminalActions.closeRegister(${handed('close')})`);
  requestCalls.splice(baseline.calls.findIndex(c => c.includes("'/api/pos/sale'") && c.includes('body: saleBody')), 0, sale);
}
/**
 * POS-1 — the refund is no longer a sale with minus amounts. In its place the page opens the sale
 * (loadSale); the refund itself goes from ReturnModal to /api/pos/returns. The items reload after it is ADDED.
 */
const INTENDED: Record<string, (old: { url: string; init: RequestInit }, vars: Vars) => { url: string; init: RequestInit }> = {
  setProductPrice: (o, v) => ({ ...o, url: '/api/pos/products?id=' + (v.contextMenu as { product: { id: string } }).product.id }),
  loadSale: (_o, v) => ({ url: '/api/pos/sales/' + (v.sale as { id: string }).id, init: 'none' as never }),
  // POS-2: a layby has its own id (pressed twice is one) and says how the deposit was paid.
  createLayby: (o) => ({ ...o, init: { ...o.init, body: JSON.stringify({ id: 'lay1', deposit_method: 'cash', ...JSON.parse(String(o.init.body)) }) } }),
  redeemLoyalty: (o, v) => ({ ...o, init: { ...o.init, body: JSON.stringify({ ...JSON.parse(String(o.init.body)), rule_id: (v.capturedPendingRedemption as { rule_id: string | null }).rule_id }) } }),
  // MB13 — who is signed in at the till goes with the question, so their own permission decides what is read.
  askAria: (o, v) => ({ ...o, init: { ...o.init, body: JSON.stringify({ ...JSON.parse(String(o.init.body)), pos_user_id: v.posUserId }) } }),
  emailReceipt: (o, v) => ({ ...o, init: { ...o.init, body: JSON.stringify({ ...JSON.parse(String(o.init.body)), email: v.email }) } }),
};

const js = (src: string) => ts.transpile(src, { target: ts.ScriptTarget.ES2022 }).trim().replace(/;$/, '');
/** Evaluate page code with `scope` standing in for the component's variables. */
const evaluate = (src: string, scope: object) => new Function('$scope', `with ($scope) { return (${js(`(${src})`)}); }`)(scope);

type Vars = Record<string, unknown>;
const full: Vars = {
  endpoint: '/api/staff/timesheets/clock-in', clockMode: 'in', clockPin: '4821',
  ids: 'p1,p2', q: 'jo & co', businessId: 'b1', posUserId: 'pu1', code: '93/0 1', productId: 'p7', p: { id: 'p8' }, msg: 'hi "there"',
  sendable: [{ ref: 'r1', total: 5 }], cart: [{ product: { id: 'p1', name: 'Flat White' }, label: 'Large', qty: 2, unitPrice: 5.5, name: 'n', price: 3 }, { product: { id: 'p2', name: 'Muffin' }, qty: 1, unitPrice: 6 }],
  selectedItems: [{ product_id: 'p1', product_name: 'Flat White', quantity: 2, unit_price: 5, tax_rate: 0, line_total: 10 }, { product_id: null, product_name: 'x', quantity: -1, unit_price: 1 }],
  sale: { id: 'old1' }, refundSale: { id: 's1', sale_number: 'S-1', payment_method: 'cash' }, grossRefund: 11, refundTotal: 9.9, proratedDiscount: 1.1,
  registerSession: { id: 'ses1' }, cashierName: ' Ada ', label: 'Table 4', customer: { id: 'c1', email: 'a@b.test' }, subtotal: 17.005, total: 18.129, layby: { id: () => 'lay1', method: 'cash' }, laybyTotal: 18.129 /* POS-2: the total without a weekend surcharge */,
  depositAmt: 3.626, laybyDueDate: '2027-02-01', dueDefault: '2027-01-22', laybyNotes: 'hold', openingFloat: '150.5', activeOutletId: 'o1', closingFloat: '310',
  giftCardCode: ' AB C/1 ', saleBody: '{"items":[1],"total_amount":5}', d: { sale: { id: 's9' } }, capturedOutletId: 'o1', capturedCustomerDetails: { name: 'Kit' },
  customerSnapshot: { id: 'c1' }, capturedBusinessId: 'b1', capturedTotal: 18.13, capturedPendingRedemption: { points_delta: -50, stamps_delta: 0, reward_redeemed: 'Coffee', rule_id: 'rw1' },
  capturedServedBy: 'Sam', activeRule: { id: 'r1', rate: 5 }, saleCents: 1813, commissionCents: 91, batchId: 'bt1',
  expiryPrompt: { product_id: 'p1', pending_date: '2027-01-05' }, showReceipt: { id: 's9' }, email: 'of-the-sale@b.test', c: { id: 'c2' }, activeCategoryId: 'cat1', newIds: ['p2', 'p1'],
  o: { id: 'on1' }, displaySuggestion: { id: 'sg1' }, missedName: ' oat milk ', missedQty: '3', missedNote: 'soon', contextMenu: { product: { id: 'p1' } },
  newPrice: '7.25', reason: 'damaged', priceOverride: { line: { product: { id: 'p1', name: 'Flat White' }, unitPrice: 5, label: 'Large' } }, token: 'tk1', idConfirmed: true,
};
/** The other branch of every `??`, `||`, `?.` and ternary in those expressions. */
const sparse: Vars = {
  ...full, posUserId: null, clockMode: 'out', endpoint: '/api/staff/timesheets/clock-out', businessId: null, label: undefined, customer: { id: undefined, email: '' },
  sale: { id: 'old2' }, refundSale: { id: 's1' }, registerSession: { id: undefined }, laybyDueDate: '', laybyNotes: '', openingFloat: '', activeOutletId: null, closingFloat: 'x',
  capturedOutletId: null, capturedCustomerDetails: null, capturedPendingRedemption: { points_delta: 0, stamps_delta: -10, reward_redeemed: undefined, rule_id: null },
  missedQty: '', missedNote: '', priceOverride: { line: { product: { id: 'p1', name: 'Flat White' }, unitPrice: 5, original_unit_price: 4 } }, idConfirmed: false, cart: [],
};

function wire(expr: string, vars: Vars) {
  const sent: unknown[] = [];
  const fake = (url: unknown, init?: RequestInit) => { sent.push({ url, init: init ?? 'none' }); return Promise.resolve(new Response('{}')); };
  vi.stubGlobal('fetch', fake);
  // An unknown name must throw, not read as undefined: a fixture gap would compare nothing.
  void evaluate(expr, { ...vars, fetch: fake, terminalActions });
  expect(sent.length).toBe(1);
  return sent[0];
}
afterEach(() => vi.unstubAllGlobals());

describe('M22 typed actions — same requests as the inline fetches', () => {
  it('the page makes the same number of requests, all through typed actions, none inline', () => {
    expect(baseline.count).toBe(60);
    expect(requestCalls.length).toBe(baseline.count);
    expect(rawFetches).toBe(0);
  });

  baseline.calls.forEach((old, i) => {
    it(`#${i + 1} ${old.slice(6, 70)}`, () => {
      const name = /^terminalActions\.(\w+)/.exec(requestCalls[i])?.[1] ?? '';
      for (const vars of [full, sparse]) {
        const was = wire(old, vars) as { url: string; init: RequestInit };
        expect(wire(requestCalls[i], vars)).toEqual(INTENDED[name] ? INTENDED[name](was, vars) : was);
      }
    });
  });

  it('every action is used by the page', () => {
    for (const name of Object.keys(terminalActions).filter(n => !ADDED.includes(n))) expect(requestCalls.some(c => c.startsWith(`terminalActions.${name}(`)), name).toBe(true);
  });

  it('an action returns the promise fetch returned, and never swallows a failure', async () => {
    const p = Promise.reject(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', () => p);
    expect(terminalActions.sendSale('{}')).toBe(p);
    // POS-1: a list the till opens with may fall back to its saved copy, so it is a promise of its own; with nothing saved it still fails.
    await expect(terminalActions.loadProducts()).rejects.toThrow('Failed to fetch');
    expect(terminalActions.earnLoyalty({ sale_id: 's', customer_id: 'c', business_id: 'b', sale_total: 1 })).toBe(p);
    await expect(p).rejects.toThrow('Failed to fetch');
  });
});

describe('M22 sale path — processSale never waits for the network', () => {
  let source = '';
  (function visit(n: ts.Node) { if (ts.isFunctionDeclaration(n) && n.name?.text === 'processSale') source = n.getText(); ts.forEachChild(n, visit); })(sf);

  function sell(over: Vars = {}) {
    const events: string[] = [];
    vi.stubGlobal('fetch', (url: string) => { events.push('send ' + url); return new Promise(() => {}); });
    const kept = new Map<string, string>();
    const device = { setItem: (k: string, v: string) => { if (k.startsWith(UNSAVED_PREFIX) && !kept.has(k)) events.push('kept on device'); kept.set(k, v); }, getItem: (k: string) => kept.get(k) ?? null, removeItem: (k: string) => { kept.delete(k); }, key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
    vi.stubGlobal('window', { localStorage: device });
    const known: Vars = {
      rewardPaysAll: false, rewardOff: 0, pendingRedemption: null, allDiscounts: [],
      unsavedRef: { current: createUnsavedSales({ send: b => terminalActions.sendSale(b), afterSave: async () => {}, currentBusiness: () => 'b1' }) },
      cart: [{ product: { id: 'p1', name: 'Flat White', price: 5 }, qty: 1, unitPrice: 5 }], customer: { id: 'c1', name: 'Jo' }, processing: false, roundedTotal: 5, ageVerified: false,
      giftCardWarnAmount: 100, scamAckRef: { current: 0 }, shouldPauseGiftCardSale: () => false, trainingMode: false, payMethod: 'card', splitCash: '', appliedDiscounts: [],
      businessId: 'b1', registerSession: { id: 'ses1' }, saleRef: { current: null }, accountTokenRef: { current: null }, onAccountCents: () => 0, SFX: { ching: () => events.push('ching') }, clearSale: () => events.push('clearSale'),
      sayBigDiscount: () => {}, manualDiscountAmt: 0, // M95: says nothing unless the owner turned it on (announce.test.ts)
      sentPrice: () => ({}), // M107: nothing for an ordinary line (customer-price.test.ts)
      hw: { sold: () => events.push('printer and drawer') }, // M66: after everything, and nothing waits for it
      alcoholStop, askAlcoholHours: () => { events.push('asked about the hours'); return new Promise(() => {}); }, // M224: no hours set, so nothing is asked and nothing waits
      dayCart: [], dayAmt: 0, // POS-2: no weekend or holiday surcharge today
      billOf, alreadyPaid, withBillLines, // POS-2: an ordinary order goes through them untouched
      paysFor, addUp: () => 0, splitRef: { current: null }, orderType: 'takeaway', docketLabel: () => 'Table 4', // POS-1: how the order is served now goes with the sale
      subtotal: 5, taxAmount: 0.45, promoDiscount: 0, tendered: 0, change: 0, splitCardAmt: 0,
      localStorage: { setItem() {}, getItem: () => null }, BroadcastChannel: class { postMessage() {} close() {} }, setTimeout: () => 0, terminalActions, console,
      alert: (m: string) => events.push('alert ' + m), ...over,
    };
    const scope = new Proxy(known, {
      has: (t, k) => typeof k === 'string' && (k in t || !(k in globalThis)),
      get: (t, k) => {
        if (k === Symbol.unscopables) return undefined;
        if (typeof k === 'string' && k in t) return t[k];
        if (typeof k === 'string' && /^set[A-Z]/.test(k)) return (v: unknown) => events.push(`${k}(${typeof v === 'function' ? 'updater' : v && typeof v === 'object' ? 'object' : String(v)})`);
        return undefined; // optional captures (served by, outlet, gift card…): unset
      },
    });
    const done = (evaluate(source, scope) as () => Promise<void>)();
    return { events, done };
  }

  it('in ONE synchronous run: lock, receipt, confirm screen, clear cart, unlock — then the request goes out', async () => {
    const { events, done } = sell();
    // No await yet: everything below already happened inside the tap.
    expect(events).toEqual(['setProcessing(true)', 'setProducts(updater)', 'setShowReceipt(object)', 'setTerminalView(confirm)', 'clearSale', 'setProcessing(false)', 'ching', 'kept on device', 'send /api/pos/sale', 'printer and drawer']);
    await done; // resolves although the server never answers
    expect(events.length).toBe(10);
  });

  it('M224 — outside the licence hours it stops before anything is taken; with no hours set nothing is asked', () => {
    const cart = [{ product: { id: 'p1', name: 'Shiraz', price: 5, alcohol_percentage: 14 }, qty: 1, unitPrice: 5 }];
    rememberAlcoholHours({ alcohol_hours: { mode: 'stop', days: [0, 1, 2, 3, 4, 5, 6].map(d => (d === (new Date().getUTCDay() + 3) % 7 ? { open: '10:00', close: '10:01' } : null)) }, business_timezone: 'UTC' });
    expect(sell({ cart }).events).toEqual(['asked about the hours']);
    rememberAlcoholHours(null);
    expect(sell({ cart }).events).toContain('send /api/pos/sale');
  });

  it('a training sale and a $0 sale send nothing', () => {
    expect(sell({ trainingMode: true }).events.filter(e => e.startsWith('send'))).toEqual([]);
    expect(sell({ roundedTotal: 0 }).events.filter(e => !e.startsWith('alert'))).toEqual([]);
  });
});
