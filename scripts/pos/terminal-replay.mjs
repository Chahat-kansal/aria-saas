#!/usr/bin/env node
/**
 * M22 POS-STORE — replay the same taps against two versions of the POS terminal and compare.
 *
 *   node scripts/pos/terminal-replay.mjs --base=<git ref> [--only=<scenario>] [--print]
 *
 * Takes the terminal page at <base> and the page in the working tree, bundles both with the real
 * components, on the React build Next ships (what the till runs), mounts each in jsdom against one
 * scripted fake server, and drives real DOM clicks, typing and keys. For every scenario it records,
 * in order: every request (URL, method, headers, exact body), every localStorage/sessionStorage
 * write, alert/confirm/prompt, customer-display message, and after every step the full HTML on
 * screen; every distinct screen React painted in between. OLD and NEW must match exactly.
 *
 * It also runs each payment with a server that NEVER answers and requires the receipt on screen and
 * an empty cart — the sale path never waits for the network.
 *
 * ADDITIONS (TILL-FIX-1): an element carrying `data-added`, the `data-product-id` attribute and the
 * `aria_pos_unsaved_sale:` storage keys are left out of the comparison, so a sprint that ADDS to the till
 * still has everything else compared. How many were left out is printed. A scenario that is meant to
 * behave differently says so (`intended`): it is not compared, NEW must pass its checks and OLD must not.
 *
 * ANOTHER TILL (TILL-NEXT): --variant=<folder beside terminal/> plays the page there as NEW and, because it is meant to
 * look different, compares what the till DOES (requests, storage, alerts, display messages) and not what it draws. Where a
 * control moved into the variant's "All tools", the replay opens that first, so a control nobody can reach fails the run.
 *
 * No network, no database, no keys. Use it for any later sprint that pulls code out of that page.
 * A step whose control is missing fails the run: a replay that clicked nothing proves nothing.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PAGE = 'src/app/pos/(fullscreen)/terminal/page.tsx';
const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const BASE = arg('base');
const VARIANT = arg('variant');
if (VARIANT && !/^[\w-]+$/.test(VARIANT)) { console.error('--variant is a folder name'); process.exit(2); }
if (!BASE) { console.error('usage: terminal-replay.mjs --base=<git ref>'); process.exit(2); }
const DESIGN = arg('design'); // --design=docket|counter|tiles: which look the variant wears. Looks only, so every design must give the same answers.
const PRINT = process.argv.includes('--print');
const require = createRequire(path.join(ROOT, 'package.json'));
const NM = path.dirname(path.dirname(require.resolve('next/package.json')));
const C = path.join(NM, 'next/dist/compiled');

/* ── bundle both pages ────────────────────────────────────────────── */
const tmp = mkdtempSync(path.join(os.tmpdir(), 'terminal-replay-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
const oldFile = path.join(tmp, 'old-page.tsx');
writeFileSync(oldFile, execFileSync('git', ['show', `${BASE}:${PAGE}`], { cwd: ROOT, maxBuffer: 1 << 26 }));
writeFileSync(path.join(tmp, 'entry.tsx'), `
  import React from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
  import Old from './old-page'; import New from ${JSON.stringify(path.join(ROOT, VARIANT ? PAGE.replace('/terminal/', `/${VARIANT}/`) : PAGE))};
  export { React, createRoot, flushSync, Old, New };`);
const { build } = await import(pathToFileURL(require.resolve('esbuild')).href).then(m => m.default ?? m);
await build({
  entryPoints: [path.join(tmp, 'entry.tsx')], outfile: path.join(tmp, 'bundle.mjs'), bundle: true, format: 'esm',
  platform: 'browser', jsx: 'automatic', logLevel: 'error', tsconfig: path.join(ROOT, 'tsconfig.json'), nodePaths: [NM],
  loader: { '.css': 'empty' }, define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' },
  alias: { '@': path.join(ROOT, 'src'), react: path.join(C, 'react'), 'react-dom': path.join(C, 'react-dom') },
});

/* ── browser ──────────────────────────────────────────────────────── */
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://till.test/pos/terminal', pretendToBeVisual: true });
const w = dom.window;
let log = [];
const T0 = Date.now();
const clean = s => String(s).replace(/:r[0-9a-z]+:/g, ':r:').replace(/(Dnd\w+)-\d+/g, '$1'); // id counters (React useId, dnd-kit) run on across mounts
for (const k of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement', 'Element', 'Node', 'Event', 'MouseEvent',
  'KeyboardEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'SVGElement', 'HTMLInputElement', 'DOMRect', 'DocumentFragment', 'ShadowRoot', 'location'])
  Object.defineProperty(globalThis, k, { value: w[k] ?? w, configurable: true, writable: true });
Object.defineProperty(globalThis, 'window', { value: w, configurable: true });
globalThis.self = w;
const raf = cb => setTimeout(() => cb(performance.now()), 4);
w.requestAnimationFrame = globalThis.requestAnimationFrame = raf;
w.cancelAnimationFrame = globalThis.cancelAnimationFrame = id => clearTimeout(id);
w.matchMedia = globalThis.matchMedia = q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
class Obs { observe() {} unobserve() {} disconnect() {} }
w.ResizeObserver = globalThis.ResizeObserver = Obs; w.IntersectionObserver = globalThis.IntersectionObserver = Obs;
w.HTMLElement.prototype.scrollIntoView = () => {}; w.HTMLElement.prototype.scrollTo = () => {};
w.HTMLCanvasElement.prototype.getContext = () => null;
w.alert = globalThis.alert = m => log.push('alert ' + m);
w.confirm = globalThis.confirm = m => { log.push('confirm ' + m); return true; };
w.prompt = globalThis.prompt = m => { log.push('prompt ' + m); return 'Table 4'; };
class BC { constructor(n) { this.n = n; } postMessage(m) { log.push(`channel ${this.n} ${JSON.stringify(m)}`); } close() {} addEventListener() {} removeEventListener() {} }
w.BroadcastChannel = globalThis.BroadcastChannel = BC;
const WIDE = process.argv.includes('--wide');
// --wide: a screen wide enough for a shop's three-column scan screen (jsdom has no matchMedia of its own)
if (WIDE) w.matchMedia = q => ({ matches: /min-width: 1000px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
const setItem = w.Storage.prototype.setItem, removeItem = w.Storage.prototype.removeItem;
w.Storage.prototype.setItem = function (k, v) { log.push(`store ${k}=${v}`); setItem.call(this, k, v); };
w.Storage.prototype.removeItem = function (k) { log.push(`unstore ${k}`); removeItem.call(this, k); };
let setAside = 0;
/** Words changed on purpose: old → new. Both sides are read with the new ones, so everything around them is still compared. */
const REWORDED = [
  // POS-1 7 — the till never charges a card; its screen said it did.
  ['>TAP TO PAY<', '>ON YOUR CARD MACHINE<'], ['>Payment approved<', '>Sale complete<'],
  [/<div style="font-size: 12px; color: var\(--text-tertiary\); text-align: center;">Tap, insert or swipe card<\/div>/g, '<div style="font-size: 13px; line-height: 1.5; max-width: 300px; color: var(--text-secondary); text-align: center;">Enter this amount on your card machine and take the payment there. This till does not charge the card. When it has gone through, confirm it here.</div>'],
];
const PICTURE = 'width: 100%; height: 100%; position: relative; display: flex; align-items: flex-end; justify-content: center; overflow: hidden;';
/** POS-1 — an item with no photo is a letter tile now, not a beer bottle (outside bottle shops). Both sides keep the frame, not the drawing. */
function framesOnly(t) {
  const frame = `<div style="${PICTURE}">`;
  t = t.replaceAll(`<div data-redrawn="item-picture" style="${PICTURE}">`, frame);
  let out = '', at = 0;
  for (;;) {
    const i = t.indexOf(frame, at); if (i < 0) return out + t.slice(at);
    let j = i + frame.length, depth = 1;
    while (depth > 0) { const o = t.indexOf('<div', j), c = t.indexOf('</div>', j); if (c < 0) return out + t.slice(at); if (o >= 0 && o < c) { depth++; j = o + 4; } else { depth--; j = c + 6; } }
    out += t.slice(at, i) + frame + '</div>'; at = j;
  }
}
function known(l) {
  // POS-2 — a venue that serves food also reads its open tables and tabs, and keeps a copy. (The floor plan's own read names the business.)
  // M62: the till gives an opening its id and a close its moment, so the server knows them again. The rest of both must be as it was.
  if (/^fetch (POST|PATCH) \/api\/pos\/sessions /.test(l) && /"(opened|closed)_at":/.test(l)) { setAside++; l = l.replace(/,"id":"[^"]+","opened_at":"[^"]+"|,"closed_at":"[^"]+"/, ''); }
  // MB13: a question to Aria from the till says who asks, so a cashier is not answered as the owner. The rest of it must be as it was.
  if (/^fetch POST \/api\/aria\/pos-chat /.test(l) && /,"pos_user_id":/.test(l)) { setAside++; l = l.replace(/,"pos_user_id":(null|"[^"]*")/, ''); }
  if (/^(un)?store aria_pos_register_op:/.test(l) || /^fetch GET \/api\/pos\/sessions\?back=1 /.test(l)) { setAside++; return null; }
  if (/^(un)?store aria_pos_(unsaved_sale|open_bills|bill_order):/.test(l) || /^fetch GET \/api\/pos\/((open-bills|tables) |keep-back\?till=1)/.test(l) || /^fetch POST \/api\/pos\/promotions\/applicable /.test(l) || /^fetch GET \/api\/pos\/basket-analysis /.test(l) || /^fetch GET \/api\/today\/strip\?/.test(l)) { /* M28: the one line at the top reads once, eight seconds in. */ /* the promotions question is asked in every shop now (POS-1) */ setAside++; return null; }
  let t = l.replace(/ data-(product-id|pos|tab)="[^"]*"/g, '');
  for (const [a, b] of REWORDED) t = t.replaceAll(a, b);
  t = framesOnly(t);
  if (t.includes('data-added=') || t.includes('data-promos=')) {
    const box = w.document.createElement('template');
    const head = t.startsWith('html ') ? 'html ' : ''; box.innerHTML = t.slice(head.length).replaceAll(' style="', ' data-s="'); // jsdom cannot read some of the page's styles back
    box.content.querySelectorAll('[data-added], [data-promos]').forEach(e => { setAside++; e.remove(); });
    t = head + box.innerHTML.replaceAll(' data-s="', ' style="');
  }
  return t;
}
/* Virtual clock + seeded randomness: both versions live through exactly the same milliseconds. */
const RealDate = Date, realImmediate = setImmediate;
let now = 0, seq = 0, seed = 1, timers = new Map();
const EPOCH = RealDate.UTC(2026, 11, 23, 2, 0, 0);
const add = (fn, ms, every, a) => { const id = ++seq; timers.set(id, { fn, at: now + Math.max(0, Number(ms) || 0), every, a, id }); return id; };
const st = (fn, ms, ...a) => add(fn, ms, null, a), si = (fn, ms, ...a) => add(fn, ms, Math.max(1, Number(ms) || 1), a), ct = id => { timers.delete(id); };
for (const g of [globalThis, w]) { g.setTimeout = st; g.setInterval = si; g.clearTimeout = ct; g.clearInterval = ct; }
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(EPOCH + now); } static now() { return EPOCH + now; } };
Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'uuid-' + Math.random().toString(36).slice(2), getRandomValues: a => a.fill(7) }, configurable: true });
const drain = async () => { for (let i = 0; i < 12; i++) await new Promise(r => realImmediate(r)); };
/** Let `ms` of till time pass, one timer at a time, with React and promises fully drained between. */
async function advance(ms) {
  const end = now + ms; await drain();
  for (;;) {
    const due = [...timers.values()].filter(t => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
    if (!due) break;
    now = Math.max(now, due.at);
    if (due.every) due.at = now + due.every; else timers.delete(due.id);
    due.fn(...due.a); await drain();
  }
  now = end;
}
const realConsole = { ...console };
const errors = [];
console.log = () => {}; console.warn = () => {}; console.info = () => {};
console.error = (...a) => { const m = String(a[0]); if (/^\[(POS money-move|batch-decrement|non-fatal)/.test(m)) log.push('console.error ' + m); };
process.on('unhandledRejection', e => log.push('unhandled ' + (e?.message ?? e)));
w.addEventListener('error', e => errors.push(e.message));

/* ── server ───────────────────────────────────────────────────────── */
const P = (id, name, price, x = {}) => ({ id, name, sku: id, barcode: '93' + id, price, cost_price: 1, tax_rate: 10, stock_quantity: 9, low_stock_threshold: 2, track_stock: true, is_active: true, category_id: 'c1', pos_categories: { name: 'Coffee', color: '#222' }, ...x });
const PRODUCTS = [P('p1', 'Flat White', 5), P('p2', 'Muffin', 6.5), P('p3', 'Shiraz', 24, { is_age_restricted: true }), P('p4', 'Magazine', 9)];
const CUSTOMER = { id: 'cu1', name: 'Jo Lee', email: 'jo@example.test', phone: '0400000000', loyalty_points: 40, points_balance: 40, total_spent: 10, preload_balance: 80 };
const SALE = { id: 'sale-9', sale_number: 'S-1009', total_amount: 5, items: [] };
const PAST = { id: 'old-1', sale_number: 'S-0001', created_at: '2026-01-02T00:00:00Z', total_amount: 18, subtotal: 20, discount_amount: 2, payment_method: 'cash', items: [{ id: 'li1', product_id: 'p1', product_name: 'Flat White', quantity: 2, unit_price: 5, line_total: 10 }, { id: 'li2', product_id: 'p2', product_name: 'Muffin', quantity: 1, unit_price: 10, line_total: 10 }] };
const SESSION = { id: 'ses1', status: 'open', opening_float: 200, opened_at: '2026-01-01T00:00:00Z', opened_by: 'Sam' };
const HANG = Symbol('hang'), DROP = Symbol('drop'), GARBAGE = Symbol('garbage');
const status = (s, b = {}) => ({ __status: s, b });
function routes() {
  let open = true; const parked = [];
  return {
    'GET /api/pos/products': () => ({ business_id: 'b1', business_name: 'Sip', business_type: 'retail', products: PRODUCTS }),
    'GET /api/pos/sessions': () => ({ openSession: open ? SESSION : null }),
    'POST /api/pos/sessions': () => { open = true; return { ok: true }; },
    'PATCH /api/pos/sessions': b => { if ('closing_float' in b) open = false; return { ok: true }; },
    'GET /api/pos/park': () => ({ parked_sales: [...parked] }),
    'POST /api/pos/park': b => { parked.push({ id: 'pk1', created_at: '2026-01-01T00:00:00Z', ...b }); return { ok: true }; },
    'DELETE /api/pos/park': () => { parked.length = 0; return { ok: true }; },
    'GET /api/pos/product-modifier-groups/bulk': () => ({ cache: Object.fromEntries(PRODUCTS.map(p => [p.id, { hasModifiers: false, hasVariants: p.id === 'p4' }])), modifierGroups: {} }),
    'GET /api/pos/variants': () => ({ variants: [{ id: 'v1', name: 'Weekly', price: 9, stock_quantity: 1 }, { id: 'v2', name: 'Monthly', price: 14, stock_quantity: 1 }], modifiers: [] }),
    'GET /api/pos/customers': () => ({ customers: [CUSTOMER] }),
    'GET /api/pos/sales': () => ({ sales: [PAST] }),
    'GET /api/pos/sales/old-1': () => ({ sale: { ...PAST, status: 'completed', items: undefined, pos_sale_items: PAST.items } }),
    'POST /api/pos/returns': () => ({ ok: true, return_number: 'RET-0001', total_refund: 9, tenders: { cash: 9 }, warnings: [] }),
    'POST /api/pos/sale': () => ({ sale: SALE }),
    'GET /api/pos/payments/gift-card': () => ({ valid: true, card: { balance: 50 } }),
    'GET /api/pos/commission-rules': () => ({ rules: [{ id: 'r1', rate: 5, min_sale_cents: 0 }] }),
    'GET /api/pos/users/me-permissions': () => ({ permissions: { can_override_price: true } }),
    'GET /api/pos/surcharge-rules': () => ({ rules: [{ id: 's1', payment_type: 'card', amount_type: 'percent', amount: 1.5, is_active: true, day_of_week: null }] }),
    'GET /api/pos/product-batches': () => ({ batches: [] }),
    'GET /api/pos/loyalty/config': () => ({ config: { program_type: 'points', points_per_dollar: 1, point_value_cents: 5, stamps_to_reward: 0, stamp_reward_text: '' } }),
    'POST /api/pos/loyalty/scan-lookup': () => ({ found: true, customer_id: 'cu2', name: 'Kit', points_balance: 7 }),
    'GET /api/products/barcode-lookup': () => ({ found: true, product: { name: 'Tim Tam', brand: 'Arnotts' } }),
    'POST /api/pos/display-suggestions': () => ({ suggestion: { id: 'sg1', offer_text: 'Muffin 10% off', discount_pct: 10 } }),
    'POST /api/aria/pos-suggestions': () => ({ suggestions: [{ id: 'p2', name: 'Muffin', price: 6.5 }] }),
    'POST /api/aria/pos-chat': () => ({ message: 'Two coffees so far.' }),
    'POST /api/staff/timesheets/clock-in': () => ({ ok: true, message: 'Clocked in' }),
  };
}
let table = {};
w.fetch = globalThis.fetch = (url, init) => {
  const method = init?.method ?? 'GET';
  log.push(`fetch ${method} ${url} ${JSON.stringify(init?.headers ?? null)} ${init?.body ?? ''} keys=${Object.keys(init ?? {}).filter(k => !(VARIANT && method === 'GET' && k === 'signal')).join()}`); // a read through lib/query/use-read carries a time limit; the server cannot see it. Saves are compared whole
  const h = table[`${method} ${String(url).split('?')[0]}`];
  let r = typeof h === 'function' ? h(init?.body ? JSON.parse(init.body) : undefined) : h ?? {};
  if (r === HANG) return new Promise(() => {});
  if (r === DROP) return new Promise((_, j) => setTimeout(() => j(new TypeError('Failed to fetch')), 3));
  const [st, body] = r.__status ? [r.__status, r.b] : [200, r];
  return new Promise(res => setTimeout(() => res(new Response(r === GARBAGE ? '<html>' : JSON.stringify(body), { status: st })), 3));
};

const { React, createRoot, flushSync, Old, New } = await import(pathToFileURL(path.join(tmp, 'bundle.mjs')).href);
const settle = () => advance(150);

/** POS-2 — a café whose server remembers its open bills. */
function CAFE_TAB() {
  const bills = [];
  return {
    'GET /api/pos/products': () => ({ business_id: 'b1', business_name: 'Sip', business_type: 'cafe', products: PRODUCTS }),
    'GET /api/pos/tables': () => ({ tables: [{ id: 't4', name: '4', seats: 2, status: 'available', element_type: 'table' }] }),
    'GET /api/pos/open-bills': () => ({ business_id: 'b1', bills }),
    'POST /api/pos/open-bills': b => {
      let x = bills.find(y => y.id === b.bill_id);
      if (!x) bills.push(x = { id: b.bill_id, number: 'POS-0001', name: b.name, table_id: b.table_id, label: b.name ?? 'Table 4', covers: null, opened_at: '2026-12-23T01:50:00Z', total: 0, paid: 0, part_payments: [], lines: [] });
      for (const l of b.lines) if (!x.lines.some(y => y.id === l.id)) { x.lines.push({ ...l, line_total: l.unit_price * l.quantity, created_at: '2026-12-23T02:00:00Z', sent_at: l.hold ? null : '2026-12-23T02:00:00Z', ready: false }); x.total += l.unit_price * l.quantity; }
      return { bill_id: x.id, sent: b.lines.length };
    },
  };
}
/* ── scenarios ────────────────────────────────────────────────────── */
const visible = e => !e.disabled;
/** What a control is called in the variant, where it is not called the same. */
const RENAMED = { 'terminal-next': [['Charge A$', 'Take payment'], ['Direct Dep.', 'Direct deposit'], ['Gift Card', 'Gift card'], ['Store Credit', 'Store credit'], ['New Sale', 'Next customer'],
  ['📧 Email', 'Email'], ['🎓', 'Training mode'], ['≡', 'All tools'], ['Close reg.', 'Close Register'], ['Split Bill', 'Split bill'], ['^EFTPOS$', '^Card$'], ['+ Cust.', 'Add customer'], ['^Layby$', '^Lay-by$']] };
let onVariant = false, reopened = 0;
const there = t => {
  if (!onVariant) return t;
  for (const [a, b] of RENAMED[VARIANT] ?? []) {
    if (t instanceof RegExp) { if (t.source === a) return new RegExp(b, t.flags); }
    else if (t === a || (a === 'Charge A$' && t.startsWith(a))) return b === 'Take payment' && WIDE && document.querySelector('[data-view="scan"]') ? 'Take $' : b;
  }
  return t;
};
function hand(host) {
  const all = sel => [...host.querySelectorAll(sel), ...[...w.document.body.children].filter(e => e !== host).flatMap(e => [...e.querySelectorAll(sel)])];
  const text = () => host.textContent + [...w.document.body.children].filter(e => e !== host).map(e => e.textContent).join(' ');
  const find = (t0, tag = 'button', t = there(t0)) => all(tag).filter(visible).filter(b => typeof t === 'string' ? b.textContent.replace(/\s+/g, ' ').includes(t) || b.title === t : t.test(b.textContent.replace(/\s+/g, ' ').trim()));
  const need = (list, what) => { if (!list.length) throw new Error('control not on screen: ' + what + ' — inputs: ' + [...host.querySelectorAll('input')].map(e => e.placeholder || e.type).join(' / ') + ' — buttons: ' + [...host.querySelectorAll('button')].map(b => b.title || b.textContent.trim().slice(0, 18)).join(' / ')); return list; };
  /** On the variant a control may be inside "All tools": open it, as a person would. No till time passes. */
  const press = async e => { e?.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await drain(); };
  const reach = async t => { if (!onVariant) return;
    if (WIDE && t instanceof RegExp && ['^EFTPOS$', '^Cash$'].includes(t.source) && !host.querySelector('.tn-over')) { await press(find(t)[0]); await press((find('Charge A$')[0] ?? find('Take payment')[0])); return; } // the scan screen has the ways to pay beside the total
    if (find(t).length) return; if (t instanceof RegExp && ['^EFTPOS$', '^Cash$'].includes(t.source)) { find('Take payment')[0]?.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await drain(); return; } // the payment buttons are one step in, beside the sale
    const grid = all('button').find(e => e.textContent.trim() === 'Grid'); if (WIDE && grid && !find(t).length && (t === 'Coffee' || PRODUCTS.some(p => typeof t === 'string' && t.startsWith(p.name)))) { await press(grid); await drain(); if (find(t).length) return; } // an item with no quick key: the grid has everything
    const b = all('button').find(e => e.textContent.trim() === 'All tools'); if (!b) return; b.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); reopened++; await drain(); };
  const snap = name => log.push(`— ${name} —`, 'html ' + host.innerHTML);
  const api = {
    snap,
    async tap(t, at = 0) { await reach(t); const l = need(find(t), String(t)); l.at(at).dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); snap('tap ' + t); await settle(host); snap('settled'); },
    /** two taps with no wait between them: both land before anything answers */
    async tapTwice(t) { await reach(t); need(find(t), String(t))[0].dispatchEvent(new w.MouseEvent('click', { bubbles: true })); need(find(t), String(t))[0].dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await settle(host); snap('twice ' + t); },
    async type(ph, v) { ph = there(ph); const i = need(all('input,textarea').filter(e => (e.placeholder || '').includes(ph) || e.type === ph), 'input ' + ph).at(-1); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i), 'value').set.call(i, v); i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(host); snap(`type ${ph}=${v}`); return i; },
    async check(n) { need([...host.querySelectorAll('input[type=checkbox]')], 'checkbox')[n].click(); await settle(host); snap('check ' + n); },
    async mouseDown(t) { need(find(t), t)[0].dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true })); await settle(host); snap('mousedown ' + t); },
    async key(k, el = w) { el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await settle(host); snap('key ' + k); },
    async scan(code) { for (const c of code) w.dispatchEvent(new w.KeyboardEvent('keydown', { key: c, bubbles: true })); w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle(host); snap('scan ' + code); },
    async tapTitle(t) { await reach(new RegExp('^' + t.replace(/[^\\w ]/g, '.') + '$', 'i')); need(all('button').filter(b => (b.title + ' ' + (b.getAttribute('aria-label') ?? '')).toLowerCase().includes(t.toLowerCase())), t)[0].dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(host); snap('title ' + t); },
    /** the innermost element with exactly this text, whatever kind it is */
    async tapText(t) { need(all('*').filter(e => e.textContent.trim() === t && ![...e.children].some(x => x.textContent.trim() === t)), t)[0].dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(host); snap('text ' + t); },
    async wait(ms) { await advance(ms); snap('wait ' + ms); },
    must(t) { t = there(t); if (!text().includes(t)) throw new Error('not on screen: ' + t); },
    mustNot(t) { t = there(t); if (text().includes(t)) throw new Error('still on screen: ' + t); },
    async hold(t) { await reach(t); need(find(t), String(t))[0].dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 })); await settle(host); snap('hold ' + t); },
    sent: re => log.filter(l => l.startsWith('fetch') && re.test(l)),
    kept: () => { const out = []; for (let i = 0; i < w.localStorage.length; i++) { const k = w.localStorage.key(i); if (k.startsWith('aria_pos_unsaved_sale:')) out.push(JSON.parse(w.localStorage.getItem(k))); } return out; },
    is(what, got, want) { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); },
    has: t => text().includes(there(t)),
    mustNotSend(re) { if (log.some(l => l.startsWith('fetch') && re.test(l))) throw new Error('should not be sent: ' + re); },
    mustAlert(re) { if (!log.some(l => l.startsWith('alert') && re.test(l))) throw new Error('nobody was told: ' + re); },
    mustNotAlert(re) { if (log.some(l => l.startsWith('alert') && re.test(l))) throw new Error('told too early or wrongly: ' + re); },
    sameKey(re, key) { const k = log.filter(l => l.startsWith('fetch') && re.test(l)).map(l => key.exec(l)?.[1]); if (k.length < 2 || !k[0] || new Set(k).size !== 1) throw new Error('keys sent: ' + JSON.stringify(k)); },
    mustSend(re) { if (!log.some(l => l.startsWith('fetch') && re.test(l))) throw new Error('never sent: ' + re); },
  };
  return api;
}
const attach = async h => { await h.type('+ Cust.', 'jo'); await h.mouseDown('Jo Lee'); };
const pay = async (h, confirm = 'Confirm Payment') => { await h.tap('Charge A$'); await h.tap(confirm); };
/** Taps the final pay button and looks at the screen in the SAME task — before any answer could come. */
const payAndLook = async (h, confirm) => { await h.tap(confirm); h.must('New Sale'); h.mustSend(/POST \/api\/pos\/sale /); };
/** A shop that lets Jo Lee buy on account, up to A$100. */
const HOUSE = owes_cents => ({ 'GET /api/pos/settings': () => ({ settings: null, seller: { name: 'Sip' }, till: { accounts: true } }), 'GET /api/pos/accounts': () => ({ accounts: [{ id: 'cu1', name: 'Jo Lee', phone: '0400000000', limit_cents: 10000, owes_cents }], as_of: new Date().toISOString() }) });
const S = {
  'card sale, customer attached, loyalty + commission': { ls: { aria_pos_user: '{"id":"u1","name":"Sam"}' }, run: async h => { await h.tap('Flat White'); await h.tapTwice('Muffin'); await attach(h); await pay(h); h.mustSend(/loyalty\/earn/); h.mustSend(/commissions/); h.mustSend(/kds\/auto-fire/); await h.tap('New Sale'); await h.tap('Muffin'); await h.wait(900); } },
  'cash sale': { run: async h => { await h.tap('Flat White'); await h.tap(/^Cash$/); await h.type('0.00', '20'); await payAndLook(h, 'Confirm Cash'); await h.tap('New Sale'); } },
  'split sale': { run: async h => { await h.tap('Muffin'); await h.tap('Charge A$'); await h.tap('Split'); await h.type('0.00', '3'); await payAndLook(h, 'Confirm Split Payment'); } },
  'gift card sale': { intended: 'what is left stays on the card and is not called change; the code does not follow the next customer', run: async h => { await h.tap('Muffin'); await h.tap('Charge A$'); await h.tap('Gift Card'); await h.type('XXXX', 'ab c'); await h.tap(/^Check$/); h.must('Left on it after this sale'); await payAndLook(h, 'Pay with Gift Card'); h.mustSend(/"payment_method":"gift_card".*"gift_card_code":"AB C","gift_card_amount":6\.5/); await h.tap('New Sale'); await h.tap('Muffin'); await h.tap('Charge A$'); await h.tap('Gift Card'); if (h.has('Available Balance')) throw new Error('the last customer\'s card is still there'); } },
  'gift card does not cover the bill': { intended: 'it pays what it has and the rest is taken in cash, both sent', r: { 'GET /api/pos/payments/gift-card': () => ({ valid: true, card: { balance: 2 } }) }, run: async h => { await h.tap('Muffin'); await h.tap('Charge A$'); await h.tap('Gift Card'); await h.type('XXXX', 'abc'); await h.tap(/^Check$/); await payAndLook(h, 'Cash · A$4.50'); h.mustSend(/"payment_method":"split".*"split_payments":\[\{"method":"gift_card","amount":2\},\{"method":"cash","amount":4\.5\}\]/); } },
  'gift card with no connection': { intended: 'an offline till says it cannot check the balance and does not take the card', run: async h => { await h.tap('Muffin'); await h.tap('Charge A$'); await h.tap('Gift Card'); await h.type('XXXX', 'abc'); await h.tap(/^Check$/); Object.defineProperty(w.navigator, 'onLine', { value: false, configurable: true }); try { await h.tap('Pay with Gift Card'); h.must('No connection, so the balance cannot be checked'); h.mustNotSend(/POST \/api\/pos\/sale/); } finally { Object.defineProperty(w.navigator, 'onLine', { value: true, configurable: true }); } } },
  'direct deposit sale': { run: async h => { await h.tap('Muffin'); await h.tap('Charge A$'); await h.tap('Direct Dep.'); await h.type('REF-', 'R1'); await payAndLook(h, 'Mark as Paid'); } },
  'store credit sale, spend refused by the server': { r: { 'POST /api/loyalty/preload/spend': () => status(409) }, run: async h => { await h.tap('Muffin'); await attach(h); await h.tap('Charge A$'); await h.tap('Store Credit'); await payAndLook(h, 'Redeem Store Credit'); await h.wait(50); h.must('NOT deducted'); } },
  'training sale sends nothing': { run: async h => { await h.tap('🎓'); await h.tap('Muffin'); await h.tap('Charge A$'); await h.tap('Complete (Training)'); if (log.some(l => /^fetch POST \/api\/pos\/sale /.test(l))) throw new Error('training sale reached the server'); } },
  'loyalty earn refused': { r: { 'POST /api/loyalty/earn': () => status(500) }, run: async h => { await h.tap('Muffin'); await attach(h); await pay(h); await h.wait(50); h.must('NOT credited'); } },
  'sale: server never answers': { r: { 'POST /api/pos/sale': () => HANG }, run: async h => { await h.tap('Flat White'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); await h.tap('New Sale'); await h.tap('Muffin'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); } },
  'sale: connection drops': { r: { 'POST /api/pos/sale': () => DROP }, run: async h => { await h.tap('Flat White'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); } },
  'sale: server error': { r: { 'POST /api/pos/sale': () => status(500, { error: 'no' }) }, run: async h => { await h.tap('Flat White'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); } },
  'sale: unreadable answer': { r: { 'POST /api/pos/sale': () => GARBAGE }, run: async h => { await h.tap('Flat White'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); } },
  'park, restore, clear': { run: async h => { await h.tap('Flat White'); await h.tap('Muffin'); await h.tap(/^Park$/); await h.tap('Table 4'); await h.tap(/^Clear$/); h.mustSend(/DELETE \/api\/pos\/park\?id=pk1/); } },
  'layby': { intended: 'the deposit says cash or card; pressed twice is one layby', run: async h => { await h.tap('Shiraz'); await attach(h); await h.tap(/^Layby$/); await h.type('Customer notes', 'hold'); await h.tap('Save Layby'); h.must('Choose cash or card for the deposit'); await h.tap(/^Cash$/, -1); await h.tap('Save Layby');
    h.is('sent', h.sent(/POST .*laybys/).map(l => /"deposit_method":"cash"/.test(l)), [true]); h.has('Tap a product'); } },
  'layby: connection drops': { intended: 'the cart stays, staff are told, and the second press sends the same layby', r: { 'POST /api/pos/laybys': () => DROP }, run: async h => { await h.tap('Shiraz'); await attach(h); await h.tap(/^Layby$/); await h.tap(/^Card$/, -1); await h.tap('Save Layby'); h.must('the layby was not saved'); await h.tap('Save Layby');
    h.is('one id', new Set(h.sent(/POST .*laybys/).map(l => l.match(/"id":"([^"]+)"/)[1])).size, 1); h.must('Shiraz'); } },
  'special instructions': { intended: 'the note is kept on the line, sent word for word, and a plain one of the same item stays its own line', run: async h => { await h.tap('Flat White'); await h.tapTitle('Line options'); await h.tap(/instructions|notes/i); await h.type('No onions', '  extra hot, half strength  '); await h.tap(/^Done$/); h.must('extra hot, half strength'); await h.tap('Flat White'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); h.mustSend(/POST \/api\/pos\/sale.*"quantity":1,.*"item_notes":"extra hot, half strength".*"quantity":1,/); } },
  'café: dine-in at a table': { intended: 'the table and "dine-in" are sent with the sale, and do not follow to the next customer', r: { 'GET /api/pos/products': () => ({ business_id: 'b1', business_name: 'Sip', business_type: 'cafe', products: PRODUCTS }), 'GET /api/pos/products/p1/modifiers': () => ({ data: [] }), 'GET /api/pos/tables': () => ({ tables: [{ id: 't4', name: 'Table 4', table_number: '4', status: 'occupied', section: 'Main', seats: 4, shape: 'square' }] }) }, run: async h => { await h.tap('Flat White'); await h.wait(300); await h.tap(/Dine/); await h.wait(200); await h.tapText('Table 4'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); h.mustSend(/POST \/api\/pos\/sale.*"order_type":"dine_in","table_id":"t4","table_label":"Table 4"/); await h.tap('New Sale'); h.mustNot('🪑 Table 4'); } },
  'café: a tab, sent, more sent, paid while the server is down': { intended: 'only new items go to the kitchen; the bill is paid as one sale naming its lines, and is off the list at once', r: CAFE_TAB, run: async h => {
    await h.tap('Flat White'); await h.tap('Table or tab'); await h.type('Name on the tab', 'Rosa'); await h.tap('Start'); await h.tap('Send to kitchen'); h.must('Rosa: sent'); h.is('cart', h.has('Charge A$5'), false);
    const first = JSON.parse(h.sent(/POST \/api\/pos\/open-bills/)[0].match(/\{"op".*\}/)[0]); h.is('first', [first.name, first.lines.map(l => [l.product_name, l.hold])], ['Rosa', [['Flat White', false]]]);
    await h.tap('Tables and tabs'); await h.tap('Rosa'); await h.tap('Add items'); await h.tap('Muffin'); await h.tap('Send to kitchen');
    const second = JSON.parse(h.sent(/POST \/api\/pos\/open-bills/)[1].match(/\{"op".*\}/)[0]); h.is('second', [second.bill_id === first.bill_id, second.lines.map(l => l.product_name)], [true, ['Muffin']]);
    table['POST /api/pos/sale'] = () => HANG;
    await h.tap('Tables and tabs'); await h.tap('Rosa'); await h.tap('Pay A$11.50'); await h.tap('Charge A$'); await h.tap('Confirm Payment');
    const sale = JSON.parse(h.sent(/POST \/api\/pos\/sale /)[0].match(/\{"idem.*\}/)[0]); h.is('sale', [sale.open_bill.id === first.bill_id, sale.items.map(i => i.line_id).sort()], [true, [first.lines[0].id, second.lines[0].id].sort()]);
    await h.tap('Tables and tabs'); h.must('No unpaid bills'); } },
  'café: the connection drops while an order is sent': { intended: 'the order is kept, staff are told the kitchen does not have it, and it goes once when the connection is back', r: CAFE_TAB, run: async h => {
    const up = table['POST /api/pos/open-bills']; table['POST /api/pos/open-bills'] = () => DROP;
    await h.tap('Flat White'); await h.tap('Table or tab'); await h.type('Name on the tab', 'Kim'); await h.tap('Start'); await h.tap('Send to kitchen'); await h.wait(200); h.must('has not reached the kitchen');
    await h.tap('Tables and tabs'); await h.tap('Kim'); h.must('Not sent yet'); await h.tap('Close'); table['POST /api/pos/open-bills'] = up; await h.tap('Try now'); await h.wait(200); h.mustNot('has not reached the kitchen');
    const ids = h.sent(/POST \/api\/pos\/open-bills/).map(l => JSON.parse(l.match(/\{"op".*\}/)[0]).send_id); h.is('one order', new Set(ids).size, 1); } },
  'café: the till was closed before an order was sent': { intended: 'an order left on the device goes to the kitchen when the till opens again', r: CAFE_TAB,
    ls: { 'aria_pos_bill_order:s1': JSON.stringify({ ref: 's1', at: 1, business_id: 'b1', label: 'Rosa', state: 'sending', tries: 1, last_try: 0, reason: null, cart: [], order: { op: 'add', bill_id: 'bill1', send_id: 's1', table_id: null, name: 'Rosa', lines: [{ id: 'l1', product_id: 'p1', product_name: 'Flat White', quantity: 1, unit_price: 5, discount_percent: 0, hold: false }] } }) },
    run: async h => { await h.wait(300); h.is('sent', h.sent(/POST \/api\/pos\/open-bills/).length, 1); await h.tap('Tables and tabs'); h.must('Rosa'); h.mustNot('not sent yet'); } },
  'Sunday surcharge': { intended: 'the surcharge is a line of its own, paid with the sale; the till is on the shop clock, not the device or UTC', r: { 'GET /api/pos/surcharge-rules': () => ({ rules: [{ id: 'd', payment_type: 'day', amount_type: 'percent', amount: 10, is_active: true, day_of_week: [0] }], venue: { timezone: 'Pacific/Kiritimati', state: 'VIC' } }) }, at: Date.UTC(2026, 11, 26, 11, 0) - Date.UTC(2026, 11, 23, 2, 0), run: async h => {
    await h.tap('Muffin'); h.must('Sunday surcharge 10%'); await h.tap('Charge A$7.15'); await h.tap('Confirm Payment'); h.must('1 items');
    const b = JSON.parse(h.sent(/POST \/api\/pos\/sale /)[0].match(/\{"idem.*\}/)[0]); h.is('sale', [b.total_amount, b.subtotal, b.tax_amount, b.items.map(i => [i.product_name, i.line_total, i.product_sku])], [7.15, 7.15, 0.65, [['Muffin', 6.5, 'p2'], ['Sunday surcharge 10%', 0.65, 'DAY-SURCHARGE']]]); } },
  'tips: on, by card and by cash': { intended: 'nothing is chosen beforehand; the tip is on top, sent apart from the total, and does not follow the next customer', r: { 'GET /api/pos/enterprise-policies': () => ({ policies: { tips: { on: true, percents: [10] } } }) }, run: async h => {
    await h.tap('Muffin'); await h.tap('Charge A$6.50'); await h.tap(/^EFTPOS|^Card$|Card/).catch(() => {}); h.must('Tip (optional)None'); await h.tap('10%'); await h.tap('Confirm Payment · A$7.15');
    const sent = n => { const b = JSON.parse(h.sent(/POST \/api\/pos\/sale /)[n].match(/\{"idem.*\}/)[0]); return [b.total_amount, b.tip_amount ?? null, b.change_given]; };
    h.is('card', sent(0), [6.5, 0.65, null]); await h.tap('New Sale');
    await h.tap('Muffin'); await h.tap('Charge A$6.50'); await h.tap('Cash'); h.must('Tip (optional)None'); await h.tap('Other'); await h.type('0.00', '1.02'); } },
  'split bill between people': { morePasses: 1 /* tips are on: the setting arrives */, intended: 'each share is paid, then the whole cart is one ordinary sale with options, customer and tips; nothing is parked', r: { 'GET /api/pos/enterprise-policies': () => ({ policies: { tips: { on: true } } }), 'POST /api/pos/sales/draft': () => ({ sale_id: 'dr1' }), 'POST /api/pos/splits': () => ({ splits: [] }) }, run: async h => { await h.tap('Flat White'); await h.tap('Muffin'); await attach(h); await h.tap('Split Bill'); await h.tap(/^Take payments$/); h.must('2 still to pay'); await h.tapTitle('Person 1 paid by cash'); await h.tapTitle('Person 2 paid by card'); await h.tap(/^Complete sale$/); h.mustNotSend(/sales\/draft/); h.mustSend(/POST \/api\/pos\/sale .*"product_id":"p1".*"customer_id":"cu1","payment_method":"split".*"total_amount":11\.5.*"split_cash":5\.75,"split_card":5\.75.*"split_payments":\[\{"method":"cash","amount":5\.75,"tip":0,"reference":"Person 1"\},\{"method":"card","amount":5\.75/); h.mustSend(/POST \/api\/pos\/splits .*"paid":true/); } },
  'split bill left, then paid by card': { morePasses: 1 /* tips are on: the setting arrives */, intended: 'cancelling writes nothing; the bill is then paid the ordinary way', r: { 'GET /api/pos/enterprise-policies': () => ({ policies: { tips: { on: true } } }), 'POST /api/pos/sales/draft': () => ({ sale_id: 'dr1' }) }, run: async h => { await h.tap('Flat White'); await h.tap('Split Bill'); await h.tap(/^Take payments$/); await h.tap(/^Back$/); await h.tap(/^Cancel$/); h.mustNotSend(/sales\/draft/); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); h.mustSend(/"payment_method":"card"/); } },
  'refund': { intended: 'the sale is opened with its real lines and goes through the return engine; "saved" only after the server says so', run: async h => { await h.tap(/Refund/); await h.type('Search receipt', 'S-00'); await h.tap('#S-0001'); await h.check(1); h.mustNotAlert(/saved|processed/); await h.tap(/^Process Return/); h.mustSend(/POST \/api\/pos\/returns.*"original_sale_id":"old-1".*"idempotency_key"/); h.mustNotSend(/POST \/api\/pos\/sale/); h.mustAlert(/Refund of A\$9\.00 saved/); } },
  'refund: connection drops, pressed again': { intended: 'nobody is told it worked; the second press sends the same key', r: { 'POST /api/pos/returns': () => DROP }, run: async h => { await h.tap(/Refund/); await h.type('Search receipt', 'S-00'); await h.tap('#S-0001'); await h.check(0); await h.tap(/^Process Return/); h.must('may not be saved yet'); await h.tap(/^Process Return/); h.mustNotAlert(/saved|processed/); h.sameKey(/POST \/api\/pos\/returns/, /"idempotency_key":"([^"]+)"/); } },
  'refund refused by the server': { intended: 'the reason stays on screen', r: { 'POST /api/pos/returns': () => status(400, { error: 'Return window expired' }) }, run: async h => { await h.tap(/Refund/); await h.type('Search receipt', 'S-00'); await h.tap('#S-0001'); await h.check(0); await h.tap(/^Process Return/); h.must('Return window expired'); h.mustNotAlert(/saved|processed/); } },
  // POS-1: the register list has a saved copy now, so its first answer lands one tick later: one more pass, same screens.
  'cashier switch, close and reopen the register': { morePasses: 1, run: async h => { await h.tap('Sam'); await h.type('Enter name', 'Ada'); await h.tap(/^Switch$/); await h.tap('Close reg.'); await h.type('0.00', '310'); await h.tap(/^Close Register$/); h.must('Register is closed'); await h.type('number', '150'); await h.tap(/Open/); h.mustSend(/"opening_float":150/); } },
  'register: opened, sold on and closed with no signal': { intended: 'all three are kept on the till and arrive once, in that order, when the signal is back', r: () => ({ 'GET /api/pos/sessions': () => ({ openSession: null }), 'POST /api/pos/sessions': () => DROP, 'PATCH /api/pos/sessions': () => DROP, 'POST /api/pos/sale': () => DROP }), run: async h => {
    await h.type('number', '150'); await h.tap(/Open/); h.must('Register opened here'); await h.tap('Flat White'); await h.tap('Charge A$'); await h.tap('Confirm Payment'); h.must('New Sale'); h.is('kept', h.kept().length, 1); await h.tap('New Sale');
    await h.tap('Close reg.'); await h.type('0.00', '150'); await h.tap(/^Close Register$/); h.must('Register is closed'); h.must('Register closed here');
    const from = h.sent(/./).length; table['POST /api/pos/sessions'] = () => ({ cashSession: SESSION }); table['PATCH /api/pos/sessions'] = () => ({ ok: true, variance_cents: 0 }); table['POST /api/pos/sale'] = () => ({ sale: SALE });
    w.dispatchEvent(new w.Event('online')); await h.wait(200); w.dispatchEvent(new w.Event('online')); await h.wait(200);
    h.is('order', h.sent(/./).slice(from).filter(l => /(POST|PATCH) \/api\/pos\/(sessions|sale) /.test(l)).map(l => l.split(' ').slice(1, 3).join(' ')), ['POST /api/pos/sessions', 'POST /api/pos/sale', 'PATCH /api/pos/sessions']);
    h.mustNot('Register closed here'); h.is('left on device', h.kept(), []); } },
  'register: already open on another till': { intended: 'a person says whether it is the same drawer; the sale waits and then goes to that register', r: () => ({ 'GET /api/pos/sessions': () => ({ openSession: null }), 'POST /api/pos/sessions': () => status(400, { error: 'A session is already open', code: 'open_elsewhere', open_session: { id: 'other-till', opened_at: '2026-12-23T00:00:00Z', opening_float: 200 } }) }), run: async h => {
    await h.type('number', '150'); await h.tap(/Open/); h.must('Is this the same cash drawer?'); await h.tap('Flat White'); await h.tap('Charge A$'); await h.tap('Confirm Payment'); h.mustNotSend(/POST \/api\/pos\/sale /);
    table['GET /api/pos/sessions'] = () => ({ openSession: { ...SESSION, id: 'other-till' } }); await h.tap(/^Same drawer/); await h.wait(100); h.mustSend(/POST \/api\/pos\/sale .*"session_id":"other-till"/); h.mustSend(/POST \/api\/pos\/audit-log .*"register_float_not_used".*"amount":150/); h.mustNot('Is this the same cash drawer?'); } },
  'cash sale with a printer and drawer': { intended: 'the drawer opens and the receipt prints by itself; the printer running out of paper is said and the sale goes on', ls: { aria_till_printers: JSON.stringify({ receipt: { how: 'usb', label: 'P', make: 'epson', width: 80, vendorId: 1, productId: 2, answers: true }, everySale: true }) }, run: async h => {
    const got = []; let paper = true, ask = 0;
    const dev = { vendorId: 1, productId: 2, configuration: { interfaces: [{ interfaceNumber: 0, alternates: [{ interfaceClass: 7, endpoints: [{ direction: 'out', type: 'bulk', endpointNumber: 1 }, { direction: 'in', type: 'bulk', endpointNumber: 2 }] }] }] }, open: async () => {}, close: async () => {}, claimInterface: async () => {}, releaseInterface: async () => {},
      transferOut: async (_e, b) => { if (b[0] === 0x10) ask = b[2]; else got.push([...b].map(x => x.toString(16).padStart(2, '0')).join('')); return { status: 'ok' }; }, transferIn: async () => ({ data: new DataView(new Uint8Array([ask === 4 && !paper ? 0x72 : 0x12]).buffer) }) };
    Object.defineProperty(w.navigator, 'usb', { value: { getDevices: async () => [dev] }, configurable: true });
    try {
      await h.tap('Muffin'); await h.tap(/^Cash$/); await h.type('0.00', '10'); await payAndLook(h, 'Confirm Cash'); await h.wait(100);
      h.is('drawer, then receipt', got.map(x => x === '1b70001e64' ? 'drawer' : x.startsWith('1b40') && x.endsWith('1d564200') ? 'receipt' : x), ['drawer', 'receipt']);
      paper = false; await h.tap('New Sale'); await h.tap('Muffin'); await h.tap(/^Cash$/); await h.type('0.00', '10'); await payAndLook(h, 'Confirm Cash'); await h.wait(100); h.must('out of paper'); h.must('The sale is not affected'); h.is('nothing more printed', got.length, 2);
      paper = true; await h.tap('New Sale'); await h.tap(/^(Print again|Try again)$/); await h.wait(100); h.is('printed on asking', got.length, 3);
    } finally { delete w.navigator.usb; } } },
  'a member is put on the order, and taken off': { intended: 'the open order is re-priced at once and says so; the line says why, and the sale carries it', r: () => ({ 'GET /api/pos/products': () => ({ ...routes()['GET /api/pos/products'](), price_rules: { stack: false, member: { group_id: 'mg', percent: 10 }, groups: [], lists: [], normal: {} } }), 'GET /api/pos/customer-prices': () => ({ standing: { groups: ['mg'], list: null } }) }), run: async h => {
    await h.tap('Flat White'); h.must('Charge A$5.00'); await attach(h); await h.wait(50); h.must('Member price, was A$5.00'); h.must('Charge A$4.50'); h.must('re-priced for');
    await h.tap('Muffin'); await h.wait(20); h.must('Charge A$10.35'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment');
    h.mustSend(/"unit_price":4\.5,.*"original_unit_price":5,"price_override_reason":"Member price","price_kind":"member".*"total_amount":10\.35/); await h.tap('New Sale'); await h.tap('Muffin'); await h.wait(20); h.must('Charge A$6.50'); } },
  'a member price with no signal': { intended: 'the customer is on the order when the signal goes: the price stays, and an item rung up after that gets it too', r: () => ({ 'GET /api/pos/products': () => ({ ...routes()['GET /api/pos/products'](), price_rules: { stack: false, member: { group_id: 'mg', percent: 10 }, groups: [], lists: [], normal: {} } }), 'GET /api/pos/customer-prices': () => ({ standing: { groups: ['mg'], list: null } }), 'POST /api/pos/sale': () => DROP }), run: async h => {
    await h.tap('Flat White'); await attach(h); await h.wait(50); for (const k of ['GET /api/pos/products', 'GET /api/pos/customer-prices', 'POST /api/pos/promotions/applicable']) table[k] = () => DROP;
    await h.tap('Muffin'); await h.wait(20); h.must('Charge A$10.35'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); h.must('1 sale not saved yet'); h.is('kept', /"price_kind":"member"/.test(h.kept()[0].body), true); } },
  'on account, under the limit': { intended: 'a customer the owner allowed can put it on account: no money is taken, the receipt is up at once, and the next customer does not start on account', r: () => HOUSE(5000), run: async h => {
    await h.tap('Muffin'); await attach(h); await h.wait(50); await h.tap('Charge A$'); await h.tap('On account'); h.must('Jo Lee owes A$50.00 now and A$56.50 after this sale. Limit A$100.00.'); await payAndLook(h, 'Put A$6.50 on account');
    h.mustSend(/"customer_id":"cu1","payment_method":"account".*"total_amount":6\.5,"cash_tendered":null/); h.mustNotSend(/account_manager_token/); await h.tap('New Sale'); await h.tap('Muffin'); await h.tap('Charge A$'); h.mustNot('On account'); h.must('Confirm Payment'); } },
  'on account, over the limit': { intended: 'it asks for a manager, and the sale says who said yes', r: () => ({ ...HOUSE(9900), 'POST /api/pos/manager-verify': () => ({ ok: true, token: 'mgr-tok', staff_name: 'Ann' }) }), run: async h => {
    await h.tap('Muffin'); await attach(h); await h.wait(50); await h.tap('Charge A$'); await h.tap('On account'); h.must('A$5.50 over their limit'); await h.tap('Ask a manager'); h.mustNotSend(/POST \/api\/pos\/sale /); for (const n of '1234') await h.tap(new RegExp('^' + n + '$')); await h.wait(50); h.must('New Sale'); h.mustSend(/"payment_method":"account".*"account_manager_token":"mgr-tok"/); } },
  'one share of a split bill on account': { intended: 'a share goes on account beside cash and card; only that share counts against the limit, over it a manager is asked, and it is one sale', r: () => ({ ...HOUSE(9500), 'POST /api/pos/manager-verify': () => ({ ok: true, token: 'mgr-tok', staff_name: 'Ann' }), 'POST /api/pos/splits': () => ({ splits: [] }) }), run: async h => {
    await h.tap('Flat White'); await h.tap('Muffin'); await attach(h); await h.wait(50); await h.tap('Split Bill'); await h.tap(/^Take payments$/); await h.tapTitle('Person 1 paid by cash'); await h.tapTitle('Person 2 on account'); h.must('Jo Lee to A$100.75, which is A$0.75 over'); await h.tap(/^Complete sale$/); h.mustNotSend(/POST \/api\/pos\/sale /); for (const n of '1234') await h.tap(new RegExp('^' + n + '$')); await h.wait(50);
    h.mustSend(/"payment_method":"split".*"account_manager_token":"mgr-tok".*"method":"cash","amount":5\.75.*"method":"account","amount":5\.75/); h.must('New Sale'); } },
  'on account with no signal': { intended: 'the last balance the till knows is used, it says how old it is, this till\'s own unsent sales are counted, and over the limit still sells', r: () => ({ ...HOUSE(9000), 'POST /api/pos/sale': () => DROP }), run: async h => {
    await h.tap('Muffin'); await attach(h); await h.wait(50); Object.defineProperty(w.navigator, 'onLine', { configurable: true, get: () => false });
    try {
      table['GET /api/pos/accounts'] = table['GET /api/pos/customers'] = () => DROP; await h.wait(3 * 3600_000); await h.tap('Charge A$'); await h.tap('On account'); h.must('What they owe was last checked 3 hours ago'); await payAndLook(h, 'Put A$6.50 on account'); h.must('1 sale not saved yet');
      await h.tap('New Sale'); await h.tap('Muffin'); await attach(h); await h.wait(50); await h.tap('Charge A$'); await h.tap('On account'); h.must('A$3.00 over their limit'); h.must('includes A$6.50 from this till'); h.must('the owner will be told'); await payAndLook(h, 'Put A$6.50 on account'); h.is('both kept', h.kept().length, 2);
    } finally { delete w.navigator.onLine; } } },
  'a booking deposit comes off the bill': { intended: 'the deposit is picked, the rest is taken by card, and both are sent', r: () => ({ 'GET /api/pos/settings': () => ({ settings: null, seller: { name: 'Sip' }, till: { deposits: true } }), 'GET /api/pos/booking-deposits': () => ({ deposits: [{ code: 'BD-1234ABCD', name: 'Kim', party: 8, date: '2026-12-23', time: '19:00', left_cents: 200 }] }) }), run: async h => {
    await h.tap('Muffin'); await h.tap('Charge A$'); await h.tap('deposit'); await h.tap('Kim, 8 people'); await payAndLook(h, 'Card · A$4.50'); h.mustSend(/"payment_method":"split".*"gift_card_code":"BD-1234ABCD".*"split_payments":\[\{"method":"gift_card","amount":2\},\{"method":"card","amount":4\.5\}\]/); } },
  'register close refused': { r: { 'PATCH /api/pos/sessions': () => status(403, { error: 'Not allowed' }) }, run: async h => { await h.tap('Close reg.'); await h.tap(/^Close Register$/); h.must('Not allowed'); } },
  'variant product, product barcode, unknown barcode, loyalty code': { run: async h => { await h.tap('Magazine'); await h.tap('Monthly'); await h.scan('93p1'); await h.scan('9300000000017'); await h.scan('0412345678'); h.mustSend(/scan-lookup/); h.mustSend(/barcode-lookup\?barcode=9300000000017/); } },
  'one scan, with a scanner registered': { intended: 'one scan is one item: it was rung up twice', r: { 'GET /api/pos/hardware-devices': () => ({ devices: [{ device_type: 'barcode_scanner', is_active: true }] }) }, run: async h => { await h.wait(50); await h.scan('93p1'); h.is('once', h.has('Charge A$5.00'), true); await h.wait(200); await h.scan('93p1'); h.is('a second scan is a second item', h.has('Charge A$10.00'), true); } },
  'a scale label': { intended: 'the item goes in at the weight on its label; a bad label adds nothing', r: { 'GET /api/pos/products': () => ({ business_id: 'b1', business_name: 'Sip', business_type: 'retail', products: [PRODUCTS[0], P('p2', 'Pie', 9, { sku: '12345', price_per_kg: 24.9, is_weight_based: true })] }), 'GET /api/pos/enterprise-policies': () => ({ policies: { scale_labels: { on: true, price: ['20'], weight: ['21'], itemDigits: 5, priceCheck: false } } }) }, run: async h => { await h.wait(50); await h.scan('2112345005003'); h.must('Pie · 0.500kg'); h.must('Charge A$12.45'); await h.wait(200); await h.scan('2112345005004'); h.must('Scan it again'); h.must('Charge A$12.45'); } },
  'every load fails': { r: Object.fromEntries(['products', 'park', 'receipt-templates', 'settings', 'surcharge-rules', 'eod-markdown', 'hardware-devices', 'layout-preferences', 'enterprise-policies', 'users/me-permissions', 'loyalty/config'].map(k => ['GET /api/pos/' + k, () => DROP])), run: async h => { await h.wait(50); } },
  'Aria chat, missed demand, display suggestion shown then skipped': { run: async h => { const i = await h.type('Ask Aria', 'how are we going'); await h.key('Enter', i); h.must('Two coffees so far.'); await h.tap('Log missed sale'); await h.type('Oat Milk', 'oat milk'); await h.type('Customer note', 'large'); await h.tap('Log it'); h.mustSend(/missed-demand/); await h.tap('Flat White'); await attach(h); await h.tap('Show on display'); await h.tap(/^Clear$/); await attach(h); await h.tap(/^Skip$/); h.mustSend(/approved/); h.mustSend(/rejected/); } },
  'Aria chat: connection drops': { r: { 'POST /api/aria/pos-chat': () => DROP }, run: async h => { const i = await h.type('Ask Aria', 'hi'); await h.key('Enter', i); h.must('Connection error'); } },
  'clock in, and with no connection': { run: async h => { await h.tap('≡'); await h.tap(/^Clock in$/); await h.type('password', '4821'); await h.tap(/^Clock In$/, -1); h.must('Clocked in'); await h.wait(2100); table['POST /api/staff/timesheets/clock-in'] = () => DROP; await h.tap(/^Clock in$/); await h.type('password', '4821'); await h.tap(/^Clock In$/, -1); h.must('Network error'); } },
  'batch confirmed, then refused by the server': { r: { 'GET /api/pos/product-batches': () => ({ batches: [{ id: 'bt1', expiry_date: '2027-03-01', quantity_remaining: 4 }] }) }, run: async h => { await h.tap('Muffin'); await h.tap('✓ Confirmed'); h.mustSend(/product-batches\/bt1\/decrement/); table['POST /api/pos/product-batches/bt1/decrement'] = () => status(500); await h.tap('Muffin'); await h.tap('✓ Confirmed'); h.must('Batch quantity was NOT updated'); } },
  'new expiry date tracked (no variants after all)': { r: { 'GET /api/pos/variants': () => ({ variants: [], modifiers: [] }) }, run: async h => { await h.tap('Magazine'); await h.type('date', '2027-04-01'); await h.tap('Add Date'); await h.tap('Yes, Track It'); h.mustSend(/"expiry_date":"2027-04-01"/); } },
  'price override': { run: async h => { await h.tap('Muffin'); await h.tap('⋮'); await h.tap('Override price'); await h.type('number', '5'); await h.type('custom reason', 'dented'); await h.tap('Apply override'); h.mustSend(/cart-line-actions.*"new_unit_price":5/); await h.tap('Charge A$'); await h.tap('Confirm Payment'); } },
  'scan and go cart': { r: { 'POST /api/pos/scan-and-go/redeem': () => ({ items: [{ product_id: 'p1', name: 'Flat White', price_cents: 500, qty: 2, age_restricted: false }] }) }, run: async h => { await h.tap('Scan customer cart'); await h.type('Cart code', 'tk1'); await h.tap(/^Load$/); await h.tap(/Add/, -1); h.mustSend(/scan-and-go\/complete/); } },
  'grid layout reset, one category and all; a save that fails': { r: { 'GET /api/pos/layout-preferences': () => ({ product_grid_order: { c1: ['p4', 'p2', 'p1'] } }) }, run: async h => { await h.tap('Coffee'); await h.tap('Customise product layout'); await h.tap('Reset product order'); table['PATCH /api/pos/layout-preferences'] = () => DROP; await h.tap('Reset ALL orders'); await h.tap(/^Done$/); h.mustSend(/"product_grid_order":\{"c1":null\}/); h.mustSend(/"product_grid_order":null/); } },
  'bottle shop: a promotion comes off the bill and grows with it': { intended: 'promotions work outside food venues and follow the cart',
    r: { 'GET /api/pos/products': () => ({ business_id: 'b1', business_name: 'Cellar', business_type: 'liquor', takes_online_orders: true, products: PRODUCTS }), 'POST /api/pos/promotions/applicable': b => { const c = b?.cart ?? []; const n = c.find(i => i.product_id === 'p2')?.quantity ?? 0; return { auto: n ? [{ promotion_id: 'pr1', promotion_name: 'Two for less', type: 'bogo', amount_off: n * 2, description: '', requires_code: false, stacks_with_others: true, stack_priority: 0 }] : [], manual: [], coupons: [] }; } },
    run: async h => { await h.tap('Flat White'); await h.tap('Muffin'); h.must('Two for less −A$2.00'); await h.tapTwice('Muffin'); h.must('Two for less −A$'); await pay(h); h.mustSend(/"promotion_id":"pr1"/); } },
  'bottle shop: a promotion taken off by hand stays off for that sale': { intended: 'it does not come back when the cart changes; the next sale gets it again',
    r: { 'GET /api/pos/products': () => ({ business_id: 'b1', business_name: 'Cellar', business_type: 'liquor', takes_online_orders: true, products: PRODUCTS }), 'POST /api/pos/promotions/applicable': b => { const c = b?.cart ?? []; const n = c.find(i => i.product_id === 'p2')?.quantity ?? 0; return { auto: n ? [{ promotion_id: 'pr1', promotion_name: 'Two for less', type: 'bogo', amount_off: n * 2, description: '', requires_code: false, stacks_with_others: true, stack_priority: 0 }] : [], manual: [], coupons: [] }; } },
    run: async h => { await h.tap('Muffin'); await h.tapTitle('Take off Two for less'); h.mustNot('Two for less −A$'); await h.tapTwice('Muffin'); await h.wait(300); h.mustNot('Two for less −A$'); await pay(h); h.mustNot('Two for less −A$'); await h.tap('New Sale'); await h.tap('Muffin'); h.must('Two for less −A$2.00'); } },
  'bottle shop: an online order rings on the till': { intended: 'the bell is for any shop that takes online orders', r: { 'GET /api/pos/products': () => ({ business_id: 'b1', business_name: 'Cellar', business_type: 'liquor', takes_online_orders: true, products: PRODUCTS }), 'GET /api/pos/online-orders': () => ({ orders: [{ id: 'on1', order_number: '#7', customer_name: 'Kit', total: 12 }] }) }, run: async h => { h.must('Incoming online orders'); h.must('1 online'); await h.tap(/^Confirm$/); h.mustSend(/online-orders\/on1/); } },
  'Aria suggests what this shop really sells together': { intended: 'the counts and the price are the shop\'s own, and Add puts the item in the cart', r: { 'GET /api/pos/basket-analysis': () => ({ days: 60, by_product: { p1: { sales: 40, with: [{ id: 'gone', together: 20 }, { id: 'p2', together: 12 }] } } }) },
    run: async h => { await h.tap('Flat White'); await h.wait(50); h.must('12 of 40 sales with Flat White also had Muffin'); h.mustNot('Schweppes'); await h.tap(/^\+ Add$/); h.must('Charge A$11.50'); h.mustNot('also had Muffin'); } },
  'bottle shop: the bell clears when the order was dealt with elsewhere': { intended: 'an order confirmed on another screen leaves this till at its next look',
    r: () => { let asked = 0; return { 'GET /api/pos/products': () => ({ business_id: 'b1', business_name: 'Cellar', business_type: 'liquor', takes_online_orders: true, products: PRODUCTS }), 'GET /api/pos/online-orders': () => ({ orders: asked++ ? [] : [{ id: 'on1', order_number: '#7', customer_name: 'Kit', total: 12 }] }) }; },
    run: async h => { h.must('Incoming online orders'); await h.wait(30100); h.mustNot('Incoming online orders'); h.mustNot('1 online'); } },
  'café: online order confirmed, product with no modifier groups': { r: { 'GET /api/pos/products': () => ({ business_id: 'b1', business_name: 'Sip', business_type: 'cafe', products: PRODUCTS }), 'GET /api/pos/online-orders': () => ({ orders: [{ id: 'on1', order_number: '#7', customer_name: 'Kit', total: 12 }] }), 'GET /api/pos/products/p4/modifiers': () => ({ data: [] }) }, run: async h => { await h.tap(/^Confirm$/); h.mustSend(/online-orders\/on1/); await h.tap('Magazine'); await h.tap('Monthly'); h.mustSend(/products\/p4\/modifiers/); await h.wait(30100); } },
  'offline sales waiting: one accepted, one refused': { ls: { aria_pos_offline_queue: JSON.stringify(['r1', 'r2'].map(ref => ({ ref, queued_at: '2026-12-01T00:00:00Z', attempts: 0, body: { items: [], total_amount: 5 } }))) }, r: { 'POST /api/pos/sync-offline': () => status(207, { synced: ['r1'], failed: [{ ref: 'r2', reason: 'x' }] }) }, run: async h => { await h.wait(10); w.dispatchEvent(new w.Event('online')); await h.wait(10); h.mustSend(/sync-offline/); } },
  /* ── TILL-FIX-1: meant to differ from the till before it ── */
  'sale: refused by the server': { intended: 'a refused sale stays on the till with its reason, and Retry sends it again with the same key',
    r: { 'POST /api/pos/sale': () => status(400, { error: 'Insufficient stock for: Flat White' }) },
    run: async h => {
      await h.tap('Flat White'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); await h.wait(50);
      h.must('1 sale not saved yet'); await h.tap('Details'); h.must('Refused: Insufficient stock for: Flat White');
      await h.wait(120000); h.is('sends by itself after a refusal', h.sent(/POST \/api\/pos\/sale /).length, 1);
      table['POST /api/pos/sale'] = () => ({ sale: SALE }); await h.tap(/^Retry$/); h.mustNot('not saved yet');
      const keys = h.sent(/POST \/api\/pos\/sale /).map(l => /"idempotency_key":"([^"]+)"/.exec(l)[1]); h.is('keys', keys[0] === keys[1] && keys.length, 2); h.is('left on device', h.kept(), []);
      h.mustSend(/kds\/auto-fire/);
    } },
  'sale: offline, then the connection comes back': { intended: 'kept, shown, sent again on its own; the next sale is not held up',
    r: { 'POST /api/pos/sale': () => DROP },
    run: async h => {
      await h.tap('Flat White'); await attach(h); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); h.must('1 sale not saved yet');
      await h.tap('New Sale'); await h.tap('Muffin'); await h.tap(/^Cash$/); await h.type('0.00', '10'); await payAndLook(h, 'Confirm Cash'); h.must('2 sales not saved yet');
      h.is('on device', h.kept().map(k => k.after.total), [5, 6.5]);
      table['POST /api/pos/sale'] = () => ({ sale: SALE }); w.dispatchEvent(new w.Event('online')); await h.wait(50); h.mustNot('not saved yet'); h.is('on device after', h.kept(), []);
      h.mustSend(/loyalty\/earn.*"sale_total":5,?/); h.mustSend(/"queued_at":"2026-12-23/);
    } },
  'sale: server never answers, then does': { intended: 'after 20 seconds staff are told; a late answer to the first try still counts, once',
    r: { 'POST /api/pos/sale': () => HANG },
    run: async h => {
      await h.tap('Flat White'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); h.mustNot('not saved yet');
      await h.wait(21000); h.must('1 sale not saved yet'); await h.tap('Details'); h.must('never charges a card');
      table['POST /api/pos/sale'] = () => ({ sale: SALE }); await h.wait(6000); h.mustNot('not saved yet'); h.is('commission or kitchen steps', h.sent(/kds\/auto-fire/).length, 1);
    } },
  'sale: 500, tries again by itself': { intended: 'a server problem is retried without anyone touching the till',
    r: { 'POST /api/pos/sale': () => status(500, { error: 'boom' }) },
    run: async h => { await h.tap('Flat White'); await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); h.must('1 sale not saved yet'); table['POST /api/pos/sale'] = () => ({ sale: SALE }); await h.wait(11000); h.mustNot('not saved yet'); h.is('sales sent', h.sent(/POST \/api\/pos\/sale /).length, 2); } },
  'sale: the till was closed before it was saved': { intended: 'a sale left on the device is sent when the till opens again, and only for its own business',
    ls: { 'aria_pos_unsaved_sale:k1': JSON.stringify({ ref: 'k1', body: '{"idempotency_key":"k1","total_amount":5}', sold_at: '2026-12-22T05:00:00.000Z', state: 'sending', attempts: 1, last_try: 0, reason: null, sale: null, after: { business_id: 'b1', receipt_id: 'TEMP-1', total: 5, item_count: 1, payment_method: 'card', customer: null, served_by: null, outlet_id: null, table_label: null, redemption: null } }),
      'aria_pos_unsaved_sale:k2': JSON.stringify({ ref: 'k2', body: '{"idempotency_key":"k2"}', sold_at: '2026-12-22T06:00:00.000Z', state: 'waiting', attempts: 1, last_try: 0, reason: 'No connection.', sale: null, after: { business_id: 'other', receipt_id: 'TEMP-2', total: 9, item_count: 1, payment_method: 'cash', customer: null, served_by: null, outlet_id: null, table_label: null, redemption: null } }) },
    run: async h => { await h.wait(5100); h.is('sent', h.sent(/POST \/api\/pos\/sale /).map(l => /"idempotency_key":"(k\d)"/.exec(l)[1]), ['k1']); h.is('kept', h.kept().map(k => k.ref), ['k2']); await h.tap('Details'); h.must('another business'); } },
  'age-restricted sale, one press': { intended: '"ID verified — complete sale" completes the sale on the first press',
    run: async h => { await h.tap('Shiraz'); await pay(h); await h.tap('ID verified'); h.must('New Sale'); h.mustSend(/"age_verified":true/); } },
  'email the receipt': { intended: 'the receipt goes to the customer of the sale',
    r: { 'POST /api/pos/email-receipt': () => ({ ok: true }) },
    run: async h => { await h.tap('Muffin'); await attach(h); await pay(h); await h.tap('📧 Email'); h.mustSend(/email-receipt.*"sale_id":"sale-9","email":"jo@example.test"/); } },
  'edit price from the item menu': { intended: 'the menu opens and the price is saved to the product',
    run: async h => { const ask = globalThis.prompt; w.prompt = globalThis.prompt = () => '7.25'; try { await h.hold('Muffin'); await h.tap('Edit price'); h.mustSend(/PATCH \/api\/pos\/products\?id=p2 .*7.25/); await h.tap('Muffin'); h.must('7.25'); } finally { w.prompt = globalThis.prompt = ask; } } },
  'edit price without permission': { intended: 'the item menu opens without "Edit price"',
    r: { 'GET /api/pos/users/me-permissions': () => ({ permissions: {} }) },
    run: async h => { await h.hold('Muffin'); h.must('View price & stock'); h.mustNot('Edit price'); } },
  'sold out and back, from the menu and from the list': { intended: 'one button for items that are not counted; a sold-out item cannot be added but one in the cart can be paid for',
    r: { 'GET /api/pos/products': () => ({ business_id: 'b1', business_name: 'Sip', business_type: 'retail', products: [P('p1', 'Flat White', 5, { track_stock: false, track_inventory: false, status: 'active' }), P('p2', 'Muffin', 6.5)] }), 'PATCH /api/pos/products/availability': () => ({ ok: true }) },
    run: async h => {
      await h.hold('Muffin'); h.mustNot('Mark sold out'); await h.tap('Cancel');
      await h.tap('Flat White'); await h.hold('Flat White'); await h.tap('Mark sold out'); h.mustSend(/availability.*"product_id":"p1","sold_out":true/); h.must('Sold out (1)');
      await h.tap('Flat White'); h.must('is marked sold out'); await h.tap('Cancel'); h.must('1 item');
      await h.tap('Charge A$'); await payAndLook(h, 'Confirm Payment'); await h.tap('New Sale');
      await h.tap('Sold out (1)'); await h.tap(/^Sold out$/); h.mustSend(/"product_id":"p1","sold_out":false/); await h.tap(/^Done$/); await h.tap('Flat White'); h.must('1 item');
      table['PATCH /api/pos/products/availability'] = () => DROP; await h.tap('Availability'); await h.tap(/^Available$/); h.must('was not changed'); h.mustNot('Sold out (');
    } },
  'a reward bought with points': { intended: 'only what the balance pays for is offered, one item comes off, the rule is named so the server takes its price',
    r: { 'GET /api/pos/customers': () => ({ customers: [{ ...CUSTOMER, points_balance: 210 }] }), 'GET /api/pos/loyalty/config': () => ({ config: { program_type: 'points', points_per_dollar: 1, point_value_cents: 1, stamps_to_reward: 0, stamp_reward_text: '', rewards: [{ id: 'rw1', label: 'Free Flat White', cost: 200, product_id: 'p1', items: { product_ids: ['p1'], category_ids: [] } }, { id: 'rw2', label: 'Free Lunch', cost: 500, product_id: 'p2', items: { product_ids: ['p2'], category_ids: [] } }] } }) },
    run: async h => {
      await attach(h); h.mustNot('Free Lunch'); await h.tap('Free Flat White (−200 pts)'); h.must('add Flat White to the order'); await h.tap('Muffin'); h.must('add Flat White to the order');
      await h.tap('Flat White'); h.must('−$5.00'); await h.tap('Charge A$'); await h.tap('Confirm Payment');
      h.mustSend(/POST \/api\/pos\/sale .*"promotion_id":"loyalty-redeem-rw1".*"amount_off":5.*"discount_amount":5/); h.mustSend(/loyalty\/redeem.*"points_delta":-200.*"rule_id":"rw1"/);
    } },
  'a free coffee on its own': { intended: 'a $0 bill paid by a reward goes through; the item taken out again uses no points',
    r: { 'GET /api/pos/customers': () => ({ customers: [{ ...CUSTOMER, points_balance: 210 }] }), 'GET /api/pos/loyalty/config': () => ({ config: { program_type: 'points', points_per_dollar: 1, point_value_cents: 1, stamps_to_reward: 0, stamp_reward_text: '', rewards: [{ id: 'rw1', label: 'Free Flat White', cost: 200, product_id: 'p1', items: { product_ids: ['p1'], category_ids: [] } }] } }) },
    run: async h => {
      await h.tap('Flat White'); await attach(h); await h.tap('Free Flat White (−200 pts)'); await h.tap('Charge A$0.00'); await h.tap('Confirm Payment'); h.mustSend(/"total_amount":0,/); h.is('redeemed', h.sent(/loyalty\/redeem/).length, 1); await h.tap('New Sale');
      await h.tap('Flat White'); await attach(h); await h.tap('Free Flat White (−200 pts)'); await h.tap('Muffin'); await h.tap(/^−$/); await h.tap('Charge A$'); await h.tap('Confirm Payment'); h.is('redeemed after the item left', h.sent(/loyalty\/redeem/).length, 1);
    } },
  'business switch': { run: async h => { await h.tap('Flat White'); w.dispatchEvent(new w.CustomEvent('aria:business-changed')); await h.wait(60); await h.tap('Muffin'); } },
};

/* ── run ──────────────────────────────────────────────────────────── */
async function play(Page, sc) {
  onVariant = !!VARIANT && Page === New;
  log = []; w.localStorage.clear(); w.sessionStorage.clear(); delete w.ariaPairs; log = [];
  for (const [k, v] of Object.entries(sc.ls ?? {})) setItem.call(w.localStorage, k, v);
  if (DESIGN) setItem.call(w.localStorage, 'aria_till_design', DESIGN);
  table = { ...routes(), ...(typeof sc.r === 'function' ? sc.r() : sc.r) }; // a pretend server with a memory starts empty for each side
  let passes = 0; const paints = []; now = sc.at ?? 0; seq = 0; seed = 1; timers = new Map();
  const host = w.document.createElement('div'); w.document.body.appendChild(host);
  const root = createRoot(host, { onRecoverableError() {} });
  let error = null;
  try {
    flushSync(() => root.render(React.createElement(React.Profiler, { id: 't', onRender: () => { passes++; const s = clean(host.innerHTML); if (s !== paints.at(-1)) paints.push(s); } }, React.createElement(Page))));
    log.push('html ' + host.innerHTML); await settle(host); log.push('— booted —', 'html ' + host.innerHTML);
    await sc.run(hand(host));
  } catch (e) { error = e.message; }
  const ids = new Map(); // which id is which, not what it is: the same sale must keep the same one
  const out = log.map(clean).map(known).filter(l => l !== null).map(l => l.replace(/uuid-[a-z0-9]+/g, u => { if (!ids.has(u)) ids.set(u, 'uuid#' + ids.size); return ids.get(u); }));
  root.unmount(); host.remove(); await drain();
  const seen = []; for (const p of paints.map(known)) if (p !== seen.at(-1)) seen.push(p);
  const storeEvents = log.filter(l => /^(un)?store aria_pos_unsaved_sale:/.test(l)).length + log.filter(l => /^fetch GET \/api\/pos\/open-bills /.test(l)).length * 3; // one read of the open bills = setting off, the kept copy, the answer. What is painted is compared
  // How many times the promotions question was asked: each answer may render the bar once and paint nothing else.
  return { log: out, passes: passes - storeEvents, paints: seen, error, promoAnswers: log.filter(l => l.startsWith('fetch POST /api/pos/promotions/applicable ')).length };
}
for (const p of [Old, New]) await play(p, S['cash sale']); // warm-up: one-off module initialisation (lazy components, Supabase client) happens here, not inside a comparison
let bad = 0, requests = new Set();
const names = Object.keys(S).filter(n => !arg('only') || n.includes(arg('only'))).filter(n => !(WIDE && n === 'a free coffee on its own')); // it takes away "the first line"; the scan screen lists the newest first, so that is another item
// Parts of the till load on first use, which paints once without them. Load them for both sides first, or whoever goes first looks different.
for (const P of [Old, New]) await play(P, S['café: dine-in at a table']);
/** A refund's key is a random number: which key is which is compared, not its digits. */
const plainKeys = () => { const ids = new Map(); return l => l.replace(/"idempotency_key":"([^"]+)"/g, (_, k) => { if (!ids.has(k)) ids.set(k, ids.size); return `"idempotency_key":"#${ids.get(k)}"`; }); };
for (const name of names) {
  const a = await play(Old, S[name]); const b = await play(New, S[name]);
  if (VARIANT) {
    // Something the base till cannot do yet: there is nothing to compare with, so the variant must do it right by itself.
    if (S[name].intended && a.error) { if (b.error) bad++; realConsole.log(`${b.error ? '✗' : '✓'} CHANGED: ${name} | TILL: ${a.error.slice(0, 160)} | VARIANT: ${(b.error ?? 'ok').slice(0, 900)}`); continue; }
    // What it draws is meant to differ; what it does is not. Step names and screens are left out, everything else must match in order.
    const does = x => x.log.filter(l => !(WIDE && /aria.pos.layout/i.test(l)) && !l.startsWith('html') && !/^— .* —$/s.test(l)).map(plainKeys()), [x, y] = [does(a), does(b)];
    const at = Array.from({ length: Math.max(x.length, y.length) }, (_, i) => i).find(i => x[i] !== y[i]);
    const ok = at === undefined && !a.error && !b.error; if (!ok) bad++;
    for (const l of y) if (l.startsWith('fetch')) requests.add(l.split(' ').slice(1, 3).join(' ').split('?')[0]);
    realConsole.log(`${ok ? '✓' : '✗'} ${name} — ${x.length}/${y.length} actions`);
    if (a.error || b.error) realConsole.log(`    TILL: ${a.error ?? 'ok'} | VARIANT: ${(b.error ?? 'ok').slice(0, 900)}`);
    if (at !== undefined) realConsole.log(`    first difference at action ${at}\n    TILL    ${(x[at] ?? '(end)').slice(0, 500)}\n    VARIANT ${(y[at] ?? '(end)').slice(0, 500)}`);
    continue;
  }
  // An intended change the base already has (a sprint that shipped) is compared like everything else.
  if (S[name].intended && a.error) {
    const good = !b.error && !!a.error;
    if (!good) bad++;
    realConsole.log(`${good ? '✓' : '✗'} CHANGED: ${name} — ${S[name].intended}\n    OLD: ${a.error ?? 'passes too: this scenario proves nothing'} | NEW: ${b.error ?? 'ok'}`);
    if (PRINT) b.log.filter(l => !l.startsWith('html')).forEach(l => realConsole.log('      ' + l.slice(0, 260)));
    continue;
  }
  const at = a.log.findIndex((l, i) => l !== b.log[i]);
  const same = at === -1 && a.log.length === b.log.length;
  for (const l of b.log) if (l.startsWith('fetch')) requests.add(l.split(' ').slice(1, 3).join(' ').split('?')[0]);
  // Every distinct screen React painted, in order — not only the ones at step boundaries.
  const painted = a.paints.length === b.paints.length && a.paints.every((p, i) => p === b.paints[i]);
  // React may run one extra pass, painting nothing, when useState is set to the value it already has;
  // the store skips it. Fewer passes with identical paints is fine; more is not.
  const ok = same && painted && !a.error && !b.error && b.passes <= a.passes + (S[name].morePasses ?? 0) + (b.promoAnswers - a.promoAnswers);
  if (!ok) bad++;
  realConsole.log(`${ok ? '✓' : '✗'} ${name} — ${b.log.filter(l => l.startsWith('fetch')).length} requests, ${b.log.filter(l => l.startsWith('html')).length} screens, ${a.paints.length}/${b.paints.length} paints, ${a.passes}/${b.passes} render passes`);
  if (a.error || b.error) realConsole.log(`    OLD: ${a.error ?? 'ok'} | NEW: ${b.error ?? 'ok'}`);
  if (!same) { const [x, y] = [a.log[at] ?? '(end)', b.log[at] ?? '(end)']; let k = 0; while (x[k] === y[k] && k < x.length) k++; realConsole.log(`    first difference at event ${at}\n    OLD …${x.slice(Math.max(0, k - 60), k + 160)}\n    NEW …${y.slice(Math.max(0, k - 60), k + 160)}`); }
  if (PRINT) b.log.filter(l => !l.startsWith('html')).forEach(l => realConsole.log('      ' + l.slice(0, 260)));
}
if (VARIANT) realConsole.log(`"All tools" opened ${reopened} times to reach a control`);
realConsole.log(`${names.length - bad}/${names.length} scenarios as expected; ${setAside} additions set aside; ${requests.size} distinct requests exercised (${((RealDate.now() - T0) / 1000).toFixed(0)} s)`);
if (process.argv.includes('--requests')) realConsole.log([...requests].sort().join('\n'));
if (errors.length) realConsole.log('page errors: ' + [...new Set(errors)].slice(0, 5).join(' | '));
process.exit(bad ? 1 : 0);
