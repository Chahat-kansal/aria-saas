// @vitest-environment jsdom
/**
 * M22 POS-STORE — proof that moving the terminal's state from useState onto the Zustand store is
 * behaviour-identical. Three layers:
 *
 *  1. MECHANISM — a harness component holds the same keys either in useState (OLD) or in the store
 *     (NEW), and the same scripted setter sequence is replayed against both under every scheduling
 *     context the terminal uses: a real DOM click (sale path: add item, pay), the continuation after
 *     an await (the background half of the sale, every load effect), a timer, and a page that is
 *     half migrated. Committed state after every step and RENDER/COMMIT COUNTS must match exactly.
 *  2. DECLARATIONS — every migrated line on the real page is its pre-M22 baseline line with only the
 *     storage changed: same variable, setter, type argument and initial expression; key == variable.
 *  3. SLICES — per-slice replay of the page's own setter sequences (clearSale, addToCartDirect,
 *     processSale's synchronous block, ...) against OLD and NEW, using the slice's real baseline
 *     initial values.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import React, { useState, useLayoutEffect, type Dispatch, type SetStateAction } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { useTerminalStore } from './use-terminal-store';
import { TERMINAL_SLICES, SLICE_OF, createTerminalStore, type TerminalKey, type TerminalSliceName } from './store';
import { parseStateDecls } from './declarations.testkit';
import baseline from './__fixtures__/terminal-usestate-baseline.json';

const PAGE = path.resolve(__dirname, '../../../app/pos/(fullscreen)/terminal/page.tsx');

beforeAll(() => {
  // Real scheduling, not act(): act() batches everything and would hide a lane difference.
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
});

type Setters = Record<string, Dispatch<SetStateAction<unknown>>>;
type Decl = { key: string; initial: unknown; store: boolean };

/** Runs `script` from inside a real click handler; `script` may be async. */
interface Probe {
  renders: number;
  commits: number;
  snapshots: Record<string, unknown>[];
  setters: Setters[];
  latest: Record<string, unknown>;
}

function Harness({ decls, probe, onClick }: { decls: Decl[]; probe: Probe; onClick: (s: Setters) => void }) {
  probe.renders++;
  const posStore = useTerminalStore();
  const values: Record<string, unknown> = {};
  const setters: Setters = {};
  for (const d of decls) {
    // Each decl is either useState (OLD) or the store (NEW); hook order is fixed per harness.
    if (d.store) {
      const [v, s] = posStore.slice(d.key as TerminalKey, d.initial);
      values[d.key] = v; setters[d.key] = s;
    } else {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      const [v, s] = useState<unknown>(d.initial);
      values[d.key] = v; setters[d.key] = s;
    }
  }
  probe.latest = values;
  useLayoutEffect(() => {
    probe.commits++;
    probe.snapshots.push({ ...values });
    probe.setters.push(setters);
  });
  return React.createElement('button', { id: 'go', onClick: () => onClick(setters) }, 'go');
}

const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
/**
 * React has drawn everything it was asked to. React runs its work on setImmediate here, and immediates run in the order they were asked for, so a few
 * turns of the loop are enough however slow the machine is. This was a wait in milliseconds: on a busy machine a timer could fire before React's own
 * turn, or the second click land inside the first one's sequence, and then OLD and NEW were given different sequences and "differed" (26 Dec 2026).
 */
const drawn = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
const net = async () => { await Promise.resolve(); await tick(0); await drawn(); }; // stands in for an awaited fetch
/** The page's own setTimeout: still a real timer callback, run after the sequence that set it has finished, at the same place every time. */
let timers: Array<() => void> = [];
const later = (fn: () => void) => { timers.push(fn); };

async function run(decls: Decl[], onClick: (s: Setters) => void | Promise<void>, clicks = 1) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const probe: Probe = { renders: 0, commits: 0, snapshots: [], setters: [], latest: {} };
  let sequence: Promise<void> = Promise.resolve(); timers = [];
  const root: Root = createRoot(host);
  flushSync(() => root.render(React.createElement(Harness, { decls, probe, onClick: (s) => { sequence = Promise.resolve(onClick(s)); } })));
  const mount = { renders: probe.renders, commits: probe.commits };
  for (let i = 0; i < clicks; i++) {
    host.querySelector('#go')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await sequence; await drawn();
    for (const fn of timers.splice(0)) { await new Promise<void>(done => setTimeout(() => { fn(); done(); }, 0)); await drawn(); }
  }
  root.unmount(); host.remove();
  return { ...probe, mount };
}

/** Same decls, all OLD vs all NEW vs alternating (half-migrated page). */
async function compare(declsBase: Array<{ key: string; initial: unknown }>, onClick: (s: Setters) => void | Promise<void>, clicks = 1) {
  const old = await run(declsBase.map(d => ({ ...d, store: false })), onClick, clicks);
  const neu = await run(declsBase.map(d => ({ ...d, store: true })), onClick, clicks);
  const mixed = await run(declsBase.map((d, i) => ({ ...d, store: i % 2 === 0 })), onClick, clicks);
  return { old, neu, mixed };
}

function expectIdentical(r: Awaited<ReturnType<typeof compare>>) {
  for (const other of [r.neu, r.mixed]) {
    expect(other.mount).toEqual(r.old.mount);
    expect(other.renders).toBe(r.old.renders);
    expect(other.commits).toBe(r.old.commits);
    expect(other.snapshots).toEqual(r.old.snapshots);
  }
}

const KEYS3 = [
  { key: 'cart', initial: [] as unknown[] },
  { key: 'selectedItem', initial: null },
  { key: 'search', initial: 'x' },
  { key: 'processing', initial: false },
];

describe('M22 mechanism — store setter == useState setter', () => {
  it('sync click with several sets → one render, same state (the add-item shape)', async () => {
    const r = await compare(KEYS3, s => {
      s.cart((c: unknown) => [...(c as unknown[]), 'a']);
      s.selectedItem('p1');
      s.search('');
      s.cart((c: unknown) => [...(c as unknown[]), 'b']);
    });
    expectIdentical(r);
    expect(r.old.renders - r.old.mount.renders).toBe(1);
    expect(r.neu.snapshots.at(-1)).toEqual({ cart: ['a', 'b'], selectedItem: 'p1', search: '', processing: false });
  });

  it('click then sets after an await → same render count (default lane, the background sale shape)', async () => {
    const r = await compare(KEYS3, async s => {
      s.processing(true);
      s.cart([]);
      await Promise.resolve();
      await net();
      s.processing(false);
      s.search('after');
      s.selectedItem('z');
    });
    expectIdentical(r);
  });

  it('sets inside a timer → same render count', async () => {
    const r = await compare(KEYS3, s => {
      later(() => { s.search('t'); s.processing(true); });
    });
    expectIdentical(r);
  });

  it('setting an identical value schedules no render (Object.is bail-out)', async () => {
    const r = await compare(KEYS3, s => { s.search('x'); s.processing(false); s.selectedItem(null); });
    expectIdentical(r);
    expect(r.neu.renders).toBe(r.neu.mount.renders);
  });

  it('updaters compose in call order, and a no-op updater returning prev bails out', async () => {
    const r = await compare(KEYS3, s => {
      s.cart((c: unknown) => [...(c as unknown[]), 1]);
      s.cart((c: unknown) => c);
      s.cart((c: unknown) => [...(c as unknown[]), 2]);
    }, 2);
    expectIdentical(r);
    expect(r.neu.snapshots.at(-1)!.cart).toEqual([1, 2, 1, 2]);
  });

  it('a batch that nets to no change (A→B→A after an await) renders but does not commit — useState\'s rule', async () => {
    const r = await compare(KEYS3, async s => {
      await net();
      s.search('b'); s.search('x'); s.processing(true); s.processing(false);
    }, 2);
    expectIdentical(r);
    expect(r.old.commits).toBe(r.old.mount.commits);
  });

  it('a render React throws away and restarts still reaches the screen (child suspended, then retried)', async () => {
    const go = async (store: boolean) => {
      const host = document.createElement('div'); document.body.appendChild(host);
      let release!: () => void; let ready = false;
      const gate = new Promise<void>(r => { release = () => { ready = true; r(); }; });
      const Child = ({ v }: { v: unknown }) => { if (v === 'new' && !ready) throw gate; return React.createElement('i', null, String(v)); };
      let set!: Dispatch<SetStateAction<string>>;
      const Page = () => {
        const t = useTerminalStore();
        const plain = useState('old');
        const [v, s] = store ? t.slice('search', 'old') : plain;
        set = s;
        return React.createElement(Child, { v });
      };
      const root = createRoot(host);
      flushSync(() => root.render(React.createElement(React.Suspense, { fallback: 'wait' }, React.createElement(Page))));
      set('new'); await tick(20); release(); await tick(400);
      const text = host.querySelector('i')?.textContent; const shown = host.querySelector('i')?.style.display;
      root.unmount(); host.remove();
      return { text, shown };
    };
    expect(await go(false)).toEqual({ text: 'new', shown: '' });
    expect(await go(true)).toEqual(await go(false));
  });

  it('a tap landing before a background update has rendered: the tap paints at once, same final state', async () => {
    // A set made after an await waits for React's next task; a tap can arrive first. On the React
    // that Next 14.2 ships (18.3 canary — what the till runs) OLD and NEW are identical: one commit
    // with both values. On npm's react 18.2 (what vitest resolves) useState paints the tap alone and
    // then again with the background value, where the store paints both at once. So this asserts what
    // holds on both builds: nothing lost, nothing late. (RUN-M22 P6 records the run on Next's build.)
    const go = async (store: boolean) => {
      const host = document.createElement('div'); document.body.appendChild(host);
      const probe: Probe = { renders: 0, commits: 0, snapshots: [], setters: [], latest: {} };
      const root = createRoot(host);
      flushSync(() => root.render(React.createElement(Harness, { decls: KEYS3.map(d => ({ ...d, store })), probe, onClick: s => s.processing(true) })));
      let afterTap: unknown;
      await new Promise<void>(done => setTimeout(() => {
        probe.setters[0].search('background');
        host.querySelector('#go')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        queueMicrotask(() => { afterTap = probe.snapshots.at(-1)!.processing; done(); });
      }, 5));
      await drawn();
      const last = probe.snapshots.at(-1);
      root.unmount(); host.remove();
      return { afterTap, last };
    };
    const old = await go(false);
    expect(old).toEqual({ afterTap: true, last: { cart: [], selectedItem: null, search: 'background', processing: true } });
    expect(await go(true)).toEqual(old);
  });

  it('setter identity is stable across renders (no effect/useCallback churn)', async () => {
    const r = await run(KEYS3.map(d => ({ ...d, store: true })), s => { s.search('a'); }, 3);
    expect(r.setters.length).toBeGreaterThan(1);
    for (const s of r.setters) for (const k of Object.keys(s)) expect(s[k]).toBe(r.setters[0][k]);
  });

  it('the store is per mount: a remount starts from the initial values (useState lifetime)', async () => {
    const a = await run(KEYS3.map(d => ({ ...d, store: true })), s => { s.search('dirty'); });
    expect(a.snapshots.at(-1)!.search).toBe('dirty');
    const b = await run(KEYS3.map(d => ({ ...d, store: true })), () => {});
    expect(b.snapshots.at(-1)!.search).toBe('x');
  });

  it('registering initial values does not notify; a real change notifies exactly once', () => {
    let n = 0;
    const h = createTerminalStore(() => { n++; });
    const [v, set] = h.slice<number>('variantQty', 1);
    expect(v).toBe(1); expect(n).toBe(0);
    expect(h.slice<number>('variantQty', 99)[0]).toBe(1); // later initial ignored, like useState
    set(1); expect(n).toBe(0);
    set(q => q + 1); expect(n).toBe(1);
    expect(h.getSlice('itemPrompts')).toEqual({ variantQty: 2 });
  });
});

describe('M22 slices — shape', () => {
  it('every key belongs to exactly one slice', () => {
    const all = Object.values(TERMINAL_SLICES).flat() as string[];
    expect(new Set(all).size).toBe(all.length);
    for (const k of all) expect(SLICE_OF[k as TerminalKey]).toBeTruthy();
  });

  it('the slices cover exactly the 149 baseline useState declarations', () => {
    const all = new Set(Object.values(TERMINAL_SLICES).flat() as string[]);
    const base = new Set(baseline.decls.map(d => d.name));
    expect(baseline.count).toBe(149);
    expect([...all].filter(k => !base.has(k))).toEqual([]);
    expect([...base].filter(k => !all.has(k))).toEqual([]);
  });
});

/** Which slices are migrated onto the store so far. Each phase adds its slices here. */
const MIGRATED_SLICES: TerminalSliceName[] = ['staff', 'register', 'settings', 'data', 'orders', 'customer', 'itemPrompts', 'payment', 'cart'];

describe('M22 declarations — the page against the pre-M22 baseline', () => {
  const page = parseStateDecls(readFileSync(PAGE, 'utf8'));
  const byName = new Map(page.map(d => [d.name, d]));

  it('every baseline declaration is still on the page exactly once', () => {
    expect(page.length).toBe(149);
    for (const b of baseline.decls) expect(page.filter(d => d.name === b.name).length).toBe(1);
  });

  it('migrated = baseline with only the storage changed (same setter, type argument, initial; key == name)', () => {
    for (const b of baseline.decls) {
      const d = byName.get(b.name)!;
      expect({ n: d.name, setter: d.setter, typeArg: d.typeArg, init: d.init }).toEqual({ n: b.name, setter: b.setter, typeArg: b.typeArg, init: b.init });
      if (d.form === 'slice') expect(d.key).toBe(b.name);
    }
  });

  it('exactly the keys of the migrated slices are on the store; nothing else', () => {
    const migrated = new Set(MIGRATED_SLICES.flatMap(s => TERMINAL_SLICES[s] as readonly string[]));
    for (const d of page) {
      expect({ name: d.name, form: d.form }).toEqual({ name: d.name, form: migrated.has(d.name) ? 'slice' : 'useState' });
    }
  });
});

/* ── Layer 3: per-slice replay of the page's own setter sequences ─────────────────────────────── */

/** The slice's real keys with their real baseline initial values (evaluated from the baseline text). */
function sliceDecls(name: TerminalSliceName) {
  const DEFAULT_GIFT_CARD_WARN_AMOUNT = 100; // value irrelevant to the comparison; same for OLD and NEW
  return (TERMINAL_SLICES[name] as readonly string[]).map(key => {
    const b = baseline.decls.find(d => d.name === key)!;
    const initial = new Function('DEFAULT_GIFT_CARD_WARN_AMOUNT', 'return (' + b.init + ');')(DEFAULT_GIFT_CARD_WARN_AMOUNT);
    return { key, initial };
  });
}
/** setter by variable name, as the page calls it: S('setRegisterError')(...) */
const S = (s: Setters) => (setterName: string) => {
  const b = baseline.decls.find(d => d.setter === setterName);
  if (!b) throw new Error('no such setter on the page: ' + setterName);
  return s[b.name];
};

const SLICE_REPLAYS: Partial<Record<TerminalSliceName, (s: Setters) => Promise<void>>> = {
  // submitClock (success then auto-close timer), as written on the page
  staff: async s => {
    const set = S(s);
    set('setShowClockModal')(true); set('setClockPin')('1234'); set('setClockMode')('out');
    set('setClockLoading')(true); set('setClockResult')(null);
    await net();
    set('setClockResult')('Clocked out'); set('setClockPin')('');
    later(() => { set('setShowClockModal')(false); set('setClockResult')(null); });
    set('setClockLoading')(false);
    // switchCashier
    set('setCashierName')('Sam'); set('setSwitchingCashier')(true);
    await net();
    set('setShowCashierModal')(false); set('setCashierName')('');
    set('setSwitchingCashier')(false);
    set('setServedBy')('Sam'); set('setPosUserId')('u1'); set('setCanOverridePrice')(true);
    set('setTrainingMode')(true); set('setTrainingOffTimer')(7); set('setTrainingMode')((t: unknown) => !t);
  },
  // openRegister (error path then success path), closeRegister
  register: async s => {
    const set = S(s);
    set('setRegisterLoading')(false); set('setShowRegisterModal')(true); set('setOpeningFloat')('150');
    set('setOpeningRegister')(true); set('setRegisterError')(null);
    await net();
    set('setRegisterError')('Failed to open register'); set('setOpeningRegister')(false);
    set('setOpeningRegister')(true); set('setRegisterError')(null);
    await net();
    set('setRegisterSession')({ id: 's1', status: 'open', opening_float: 150, opened_at: 'x', opened_by: null });
    set('setShowRegisterModal')(false); set('setOpeningRegister')(false);
    set('setShowCloseModal')(true); set('setClosingFloat')('300'); set('setClosingRegister')(true);
    await net();
    set('setShowCloseModal')(false); set('setClosingFloat')(''); set('setClosingRegister')(false);
  },
  // layout / grid order / Aria chat / missed demand — the settings handlers' shapes
  settings: async s => {
    const set = S(s);
    set('setShowMobileBanner')(true); set('setLayout')('shelf'); set('setTerminalLayoutOverride')('grid');
    set('setProductGridOrder')({ c1: ['a', 'b'] });
    set('setProductGridOrder')((prev: unknown) => { if (!prev) return null; const next = { ...(prev as Record<string, string[]>) }; delete next.c1; return Object.keys(next).length ? next : null; });
    set('setGridCustomising')(true);
    set('setAriaOpen')(true); set('setChatInput')('hi');
    set('setChatMessages')((m: unknown) => [...(m as unknown[]), { role: 'user', content: 'hi', ts: 1 }]);
    set('setChatInput')(''); set('setChatLoading')(true);
    await net();
    set('setChatMessages')((m: unknown) => [...(m as unknown[]), { role: 'assistant', content: 'ok', ts: 2 }]);
    set('setChatLoading')(false);
    set('setShowMissedModal')(true); set('setMissedName')('oat milk'); set('setMissedQty')('2'); set('setMissedNote')('n');
    set('setSavingMissed')(true); await net(); set('setSavingMissed')(false); set('setShowMissedModal')(false);
    set('setShowQuickPanel')((v: unknown) => !v); set('setShowCafeSetup')(true); set('setShowShortcutsModal')(true);
    set('setReceiptTemplate')({ id: 't' }); set('setPosSettings')({ x: 1 });
  },
  // boot load (Promise.all continuation) then handleBusinessChange, as written on the page
  data: async s => {
    const set = S(s);
    const prods = [{ id: 'p1', track_stock: true, stock_quantity: 2, low_stock_threshold: 5, is_active: true }, { id: 'p2', track_stock: false, stock_quantity: 0, is_active: true }];
    await net();
    set('setBusinessId')('b1'); set('setBusinessName')('Sip'); set('setBusinessType')('cafe');
    set('setProducts')(prods); set('setParkedSales')([]);
    set('setLowStockItems')(prods.filter(p => p.track_stock && p.stock_quantity <= (p.low_stock_threshold ?? 5) && p.is_active));
    set('setLoading')(false);
    set('setOutlets')([{ id: 'o1' }]); set('setActiveOutletId')('o1'); set('setHasDedicatedScanner')(true);
    // handleBusinessChange
    set('setSwitchingBusiness')(true); set('setParkedSales')([]); set('setLowStockItems')([]);
    await net();
    set('setBusinessId')('b2'); set('setBusinessName')('Other'); set('setProducts')([]); set('setLowStockItems')([]);
    set('setSwitchingBusiness')(false);
    set('setLowStockDismissed')(true); set('setShowOutletDropdown')((v: unknown) => !v);
    set('setBarcodeScanning')(true); await net(); set('setBarcodeLookupHit')({ name: 'x' }); set('setBarcodeScanning')(false);
    set('setRecentSales')((prev: unknown) => [{ id: 's', total: 1, items: 1, time: 0 }, ...(prev as unknown[])].slice(0, 5));
  },
  // order type, floor plan, KDS channel, online-order poll, scan & go
  orders: async s => {
    const set = S(s);
    set('setOrderType')('dine_in'); set('setShowFloorPlan')(true); set('setSelectedTable')({ id: 't1', name: 'T1' });
    set('setShowFloorPlan')(false); set('setFloorPlanEditMode')((v: unknown) => !v);
    await net();
    set('setKdsReadyOrders')((prev: unknown) => [...new Set([...(prev as string[]), 'sale1'])]);
    set('setKdsReadyOrders')((prev: unknown) => [...new Set([...(prev as string[]), 'sale1'])]);
    set('setShowKdsTracker')(true);
    await net();
    set('setPendingOnlineOrders')([{ id: 'o', order_number: '1', customer_name: 'A', total: 5 }]); set('setShowOnlineBell')(true);
    set('setScanGoOpen')(true); set('setScanGoOpen')(false);
  },
  // customer search → attach → scan-replace prompt → loyalty config → redeem/clear, as on the page
  customer: async s => {
    const set = S(s);
    set('setCustomerSearch')('ja');
    await net();
    set('setCustomerResults')([{ id: 'c1', name: 'Jay' }]);
    set('setCustomer')({ id: 'c1', name: 'Jay', points_balance: 10 }); set('setCustomerResults')([]); set('setCustomerSearch')('');
    set('setCustomerScan')({ kind: 'looking' });
    await net();
    set('setCustomerScan')({ kind: 'replace', incoming: { id: 'c2' }, current: { id: 'c1' } }); set('setCustomerScan')(null);
    set('setLoyaltyConfig')({ program_type: 'points', points_per_dollar: 1, point_value_cents: 1, stamps_to_reward: 10, stamp_reward_text: '' });
    set('setRedeemActive')(true); set('setPendingRedemption')({ discount_dollars: 5 });
    set('setPendingRedemption')(null); set('setRedeemActive')(false);
    set('setSuggestionLoading')(true); await net(); set('setDisplaySuggestion')({ id: 'd', offer_text: 'x', discount_pct: 10 }); set('setSuggestionLoading')(false);
    set('setShowCustomerCapture')(true); set('setCustomerDetails')({ name: 'Jay' }); set('setShowCustomerCapture')(false);
    set('setCustomer')(null); set('setCustomerSearch')(''); set('setPendingRedemption')(null);
  },
  // the sheets between a tap and a cart line: variant, weight, serial, pharmacy, expiry, custom item, modifiers
  itemPrompts: async s => {
    const set = S(s);
    set('setVariantLoading')(true);
    await net();
    set('setVariantModal')({ product: { id: 'p' }, variantGroups: [], modifiers: [] });
    set('setSelectedVariants')({}); set('setSelectedMods')({}); set('setVariantQty')(1); set('setVariantLoading')(false);
    set('setSelectedVariants')((v: unknown) => ({ ...(v as object), Size: 'L' }));
    set('setSelectedMods')((m: unknown) => ({ ...(m as object), oat: !(m as Record<string, boolean>).oat }));
    set('setVariantQty')((q: unknown) => Math.max(1, (q as number) - 1)); set('setVariantQty')((q: unknown) => (q as number) + 1);
    set('setVariantModal')(null);
    set('setSimplePriceModal')({ product: { id: 'p' }, variants: [] }); set('setSimplePriceModal')(null);
    set('setWeightModal')({ product: { id: 'w' } }); set('setWeightInput')('0.5'); set('setWeightModal')(null); set('setWeightInput')('');
    set('setSerialPrompt')({ product: { id: 's' } }); set('setSerialInput')('SN1'); set('setSerialPrompt')(null); set('setSerialInput')('');
    set('setPharmPrompt')({ product: { id: 'ph' } }); set('setPharmConfirmed')(true); set('setPharmPrompt')(null);
    set('setExpiryPrompt')({ product_id: 'e', product_name: 'E', existing_batch: null, mode: 'ask_new', pending_date: '' });
    set('setExpiryPrompt')((p: unknown) => p ? { ...(p as object), pending_date: '2027-01-01' } : p); set('setExpiryPrompt')(null);
    set('setShowCustomItem')(true);
    set('setCustomItemForm')((f: unknown) => ({ ...(f as object), desc: 'Misc', price: '3' }));
    set('setCustomItemForm')({ desc: '', price: '', qty: '1', taxable: true, isNote: false }); set('setShowCustomItem')(false);
    set('setBundleModal')({ product: {}, bundleProduct: {}, bundlePrice: 9 }); set('setBundleModal')(null);
    set('setModifierModalProduct')({ id: 'm' }); set('setModifierModalProduct')(null);
    set('setSandwichBuilderProduct')({ id: 'sb' }); set('setSandwichBuilderProduct')(null);
    set('setModifierPicker')({ product: { id: 'mp' } }); set('setModifierPicker')(null);
    set('setPriceOverride')({ index: 0, line: {} }); set('setPriceOverride')(null);
    set('setEditNotesState')({ index: 0, line: {} }); set('setEditNotesState')(null);
    set('setPriceCheckMode')((v: unknown) => !v); set('setPriceCheckProd')({ id: 'pc' }); set('setPriceCheckProd')(null);
    set('setContextMenu')({ product: {}, x: 1, y: 2 }); set('setContextMenu')(null);
    set('setShowAgeModal')(true); set('setShowAgeModal')(false); set('setShowScamPause')(true); set('setShowScamPause')(false);
  },
  // tender → processSale's synchronous block → background receipt patch; gift card; refund; layby; parked
  payment: async s => {
    const set = S(s);
    set('setPayMethod')('cash'); set('setCashTendered')('50'); set('setSplitCash')('');
    set('setGiftCardChecking')(true); set('setGiftCardError')(''); set('setGiftCardBalance')(null);
    await net();
    set('setGiftCardBalance')(20); set('setGiftCardChecking')(false);
    // processSale — synchronous half, all in the click
    set('setProcessing')(true);
    set('setShowReceipt')({ id: 'TEMP-1', total_amount: 12.5, payment_method: 'cash', sale_number: '…' });
    set('setTerminalView')('confirm');
    set('setCashTendered')(''); set('setSplitCash')('');
    set('setProcessing')(false);
    // background half, after the awaited POST
    await net();
    set('setShowReceipt')((prev: unknown) => prev ? { id: 'real', sale_number: 'S-1' } : prev);
    set('setTerminalView')('pos'); set('setShowReceiptModal')(true); set('setReprintSale')({ id: 'real' }); set('setShowReceiptModal')(false);
    set('setShowRefundModal')(true); set('setRefundSearch')('S-1'); await net(); set('setRefundResults')([{ id: 'real' }]);
    set('setRefundSale')({ id: 'real' }); set('setRefundItems')((r: unknown) => ({ ...(r as object), i1: true }));
    set('setProcessingRefund')(true); await net(); set('setProcessingRefund')(false); set('setShowRefundModal')(false);
    set('setShowLaybyModal')(true); set('setLaybyDeposit')('10'); set('setLaybyDueDate')('2027-01-01'); set('setLaybyNotes')('n');
    set('setLaybyLoading')(true); await net(); set('setLaybyLoading')(false); set('setShowLaybyModal')(false);
    set('setShowParked')((v: unknown) => !v); set('setShowSplitModal')(true); set('setSplitSaleId')('real'); set('setShowSplitModal')(false);
    set('setDirectDepositRef')('ref'); set('setDirectDepositName')('n'); set('setGiftCardCode')('GC');
    set('setEodMarkdown')({ discount_pct: 20, name: 'EOD', category_id: null }); set('setSurchargeRules')([]); set('setGiftCardWarnAmount')(150);
  },
  // the hot path: two taps on one product (addToCartDirect), qty, discounts, suggestions, clearSale,
  // parked restore, then the background half touching the NEXT customer's cart state
  cart: async s => {
    const set = S(s);
    type Line = { id: string; qty: number };
    const add = (id: string) => {
      set('setCart')((c: unknown) => { const cs = c as Line[]; return cs.find(l => l.id === id) ? cs.map(l => l.id === id ? { ...l, qty: l.qty + 1 } : l) : [...cs, { id, qty: 1 }]; });
      set('setSelectedItem')(id); set('setLastAddedId')(id); set('setAgentUpsellProduct')(id === 'p2' ? { id: 'up' } : null);
      set('setRecentProductIds')((prev: unknown) => [id, ...(prev as string[]).filter(x => x !== id)].slice(0, 8));
      set('setSearch')(''); set('setMobileTab')('cart');
    };
    add('p1'); add('p1'); add('p2');
    await net();
    set('setCart')((c: unknown) => (c as Line[]).filter(l => l.id !== 'p2'));
    set('setDiscountMode')('pct'); set('setDiscountVal')('10'); set('setManualDiscountAmt')(1.25);
    set('setAppliedDiscounts')((d: unknown) => [...(d as unknown[]), { id: 'd', amount_off: 2 }]);
    set('setSuggestionsLoading')(true); await net(); set('setSuggestions')([{ id: 's', name: 'Muffin', price: 5 }]); set('setSuggestionsLoading')(false);
    set('setAgeVerified')(true); set('setActiveCategory')('Coffee'); set('setSearch')('flat');
    await net();
    // clearSale — every set in one batch
    set('setCart')([]); set('setSelectedItem')(null); set('setDiscountMode')(null); set('setDiscountVal')('');
    set('setAgeVerified')(false); set('setSuggestions')([]); set('setAppliedDiscounts')([]); set('setManualDiscountAmt')(0);
    // next customer's first item is rung up while the last sale's POST is still in flight
    await net();
    add('p3');
    await net();
    set('setMobileTab')('products'); set('setActiveCategory')(null);
  },
};

describe('M22 slices — replay of the page\'s own sequences: OLD (useState) vs NEW (store) vs half-migrated', () => {
  for (const name of Object.keys(SLICE_REPLAYS) as TerminalSliceName[]) {
    it(`${name}: identical committed state after every render, identical render/commit counts`, async () => {
      const r = await compare(sliceDecls(name), SLICE_REPLAYS[name]!, 2);
      expectIdentical(r);
      expect(r.old.commits).toBeGreaterThan(r.old.mount.commits + 2); // the replay really drove renders
    });
  }
});
