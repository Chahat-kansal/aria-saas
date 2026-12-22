/**
 * M22 POS-STORE — the POS terminal's state, on ONE Zustand store, organised by slices.
 *
 * EXTRACT, DON'T REWRITE. The terminal page (src/app/pos/(fullscreen)/terminal/page.tsx) held its
 * state in 149 `useState` calls on one component. This module moves that state, unchanged, into a
 * per-terminal Zustand store so the next sprints can pull components and typed actions out of the
 * 4,800-line page without threading 149 props.
 *
 * WHAT "UNCHANGED" MEANS, AND HOW IT IS HELD:
 *  - Every `const [x, setX] = useState<T>(init)` becomes `const [x, setX] = terminal.slice<T>('x', init)`
 *    — same variable, same setter name, same type argument, same initial expression, same line.
 *    terminal-store.test.ts compares every migrated line against the pre-M22 baseline.
 *  - The setter honours React's useState contract exactly: value or updater, stable identity for the
 *    life of the page, and an Object.is bail-out (setting the same value does not re-render).
 *  - RENDER SCHEDULING IS REACT'S, NOT ZUSTAND'S. The page does NOT subscribe through Zustand's
 *    `useStore` (useSyncExternalStore), because that forces every store update onto React's SYNC
 *    lane. `useState` updates fired after an `await` (the background half of the sale, every load
 *    effect) run on the DEFAULT lane — so a page half on useState and half on uSES would render
 *    TWICE where it rendered once. Instead the store notifies ONE `useReducer` dispatch on the page,
 *    called from inside the setter's own call stack, so React assigns it exactly the lane a
 *    `useState` setter would have had at that point. Render counts are therefore identical by
 *    construction — and proven, not assumed, in terminal-store.test.ts.
 *  - The store is PER PAGE INSTANCE, never module-global. `useState` resets when the terminal
 *    unmounts (navigate away and back); a global store would carry a stale cart into the next mount.
 *
 * SAFE FOR THE SALE PATH: a setter is synchronous, does no I/O, awaits nothing, and allocates one
 * object per real change. Nothing here touches the network or the offline queue.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Dispatch, SetStateAction } from 'react';

/**
 * The slices. Each key is the exact state variable name on the terminal page. A key belongs to
 * exactly one slice (asserted by the test). Grouping only — the store is one flat object, because
 * the page's handlers read across slices in a single render and that must stay one consistent read.
 */
export const TERMINAL_SLICES = {
  /** Catalogue, venue and device facts loaded at boot / on business switch. */
  data: [
    'products', 'parkedSales', 'loading', 'businessId', 'businessName', 'lowStockItems',
    'lowStockDismissed', 'recentSales', 'switchingBusiness', 'businessType', 'outlets',
    'activeOutletId', 'showOutletDropdown', 'barcodeLookupHit', 'barcodeScanning',
    'hasDedicatedScanner',
  ],
  /** Who is on the register: clock in/out, cashier, commission attribution, permissions, training. */
  staff: [
    'showClockModal', 'clockPin', 'clockMode', 'clockResult', 'clockLoading', 'servedBy',
    'posUserId', 'showCashierModal', 'cashierName', 'switchingCashier', 'canOverridePrice',
    'trainingMode', 'trainingOffTimer',
  ],
  /** Register (cash session) open/close. */
  register: [
    'registerSession', 'registerLoading', 'showRegisterModal', 'openingFloat', 'openingRegister',
    'closingRegister', 'showCloseModal', 'closingFloat', 'registerError',
  ],
  /** Terminal settings and non-sale UI: layout, grid order, Aria chat, missed demand, panels. */
  settings: [
    'showMobileBanner', 'productGridOrder', 'gridCustomising', 'ariaOpen', 'chatInput',
    'chatMessages', 'chatLoading', 'showMissedModal', 'missedName', 'missedQty', 'missedNote',
    'savingMissed', 'showQuickPanel', 'receiptTemplate', 'posSettings', 'currentLayout',
    'terminalLayoutOverride', 'showCafeSetup', 'showShortcutsModal',
  ],
  /** Tables and orders: order type, floor plan, KDS, online orders, scan & go. */
  orders: [
    'orderType', 'showFloorPlan', 'selectedTable', 'floorPlanEditMode', 'showKdsTracker',
    'kdsReadyOrders', 'pendingOnlineOrders', 'showOnlineBell', 'scanGoOpen',
  ],
  /** Customer and loyalty. */
  customer: [
    'customer', 'customerSearch', 'customerResults', 'customerScan', 'displaySuggestion',
    'suggestionLoading', 'loyaltyConfig', 'redeemActive', 'pendingRedemption', 'customerDetails',
    'showCustomerCapture',
  ],
  /** The prompts and sheets that sit between a tap and a cart line. */
  itemPrompts: [
    'pharmPrompt', 'pharmConfirmed', 'serialPrompt', 'serialInput', 'variantModal',
    'selectedVariants', 'selectedMods', 'variantQty', 'variantLoading', 'simplePriceModal',
    'weightModal', 'weightInput', 'showAgeModal', 'showScamPause', 'expiryPrompt', 'bundleModal',
    'showCustomItem', 'customItemForm', 'modifierModalProduct', 'sandwichBuilderProduct',
    'modifierPicker', 'priceOverride', 'editNotesState', 'priceCheckMode', 'priceCheckProd',
    'contextMenu',
  ],
  /** Tender, receipt, refunds, layby, parked list, surcharges. */
  payment: [
    'payMethod', 'eodMarkdown', 'surchargeRules', 'cashTendered', 'splitCash', 'processing',
    'showReceipt', 'giftCardCode', 'giftCardBalance', 'giftCardChecking', 'giftCardError',
    'directDepositRef', 'directDepositName', 'giftCardWarnAmount', 'terminalView',
    'showReceiptModal', 'reprintSale', 'showSplitModal', 'splitSaleId', 'showRefundModal',
    'refundSearch', 'refundResults', 'refundSale', 'refundItems', 'processingRefund',
    'showLaybyModal', 'laybyDeposit', 'laybyDueDate', 'laybyNotes', 'laybyLoading', 'showParked',
  ],
  /** The cart — the hot path. */
  cart: [
    'cart', 'selectedItem', 'lastAddedId', 'agentUpsellProduct', 'discountMode', 'discountVal',
    'appliedDiscounts', 'manualDiscountAmt', 'recentProductIds', 'search', 'activeCategory',
    'mobileTab', 'ageVerified', 'suggestions', 'suggestionsLoading',
  ],
} as const;

export type TerminalSliceName = keyof typeof TERMINAL_SLICES;
export type TerminalKey = (typeof TERMINAL_SLICES)[TerminalSliceName][number];

/** key → slice, for diagnostics and the selector helpers. */
export const SLICE_OF: Readonly<Record<TerminalKey, TerminalSliceName>> = (() => {
  const out = {} as Record<TerminalKey, TerminalSliceName>;
  for (const name of Object.keys(TERMINAL_SLICES) as TerminalSliceName[]) {
    for (const key of TERMINAL_SLICES[name]) out[key as TerminalKey] = name;
  }
  return out;
})();

/** The store's state: one flat record. Values are typed at the page's call site (see `slice`). */
export type TerminalState = Partial<Record<TerminalKey, unknown>>;

export interface TerminalStoreHandle {
  /** The underlying Zustand store — for extracted children (`useStore(handle.store, sel)`) and actions. */
  readonly store: StoreApi<TerminalState>;
  /**
   * useState, backed by the store. NOT a hook: it calls no React hook, so it is safe wherever the
   * page calls it. The first call for a key registers its initial value (silently — no render);
   * every later call ignores `initial`, exactly as useState ignores its argument after mount.
   */
  slice<T>(key: TerminalKey, initial: T): [T, Dispatch<SetStateAction<T>>];
  /** Snapshot of one slice's keys, e.g. for a replay test or a debug panel. */
  getSlice(name: TerminalSliceName): Record<string, unknown>;
  /**
   * Render bookkeeping for use-terminal-store.ts — NOT for page code.
   * `markRendered()` records the state this render reads; `markCommitted()` (from an insertion
   * effect) promotes that record once React has committed the render; `changedSinceCommit()` is true
   * when some key differs (Object.is) from it. Together they give React's per-hook "net change"
   * rule: a batch that ends where it started (A→B→A) renders and then bails out WITHOUT committing,
   * exactly as the 149 useStates did. (Without this, P1's register replay committed 9× vs 7×.)
   * It must compare with the last COMMITTED render, not the last attempted one: React may discard a
   * render (interrupted, or a child suspended above it) and run it again, and the second attempt
   * has to see the change too or the screen would keep the old value.
   */
  markRendered(): void;
  markCommitted(): void;
  changedSinceCommit(): boolean;
}

/**
 * Build a terminal store. `notify` is called once per real change, synchronously, from inside the
 * setter — pass a React `useReducer` dispatch (see use-terminal-store.ts) so React schedules the
 * render exactly as it would have scheduled the useState update it replaces.
 */
export function createTerminalStore(notify: () => void): TerminalStoreHandle {
  const store = createStore<TerminalState>()(() => ({}));
  const setters = new Map<TerminalKey, Dispatch<SetStateAction<unknown>>>();
  let silent = false;
  let rendered: TerminalState = store.getState();
  let committed: TerminalState = rendered;
  store.subscribe(() => { if (!silent) notify(); });

  function setterFor(key: TerminalKey): Dispatch<SetStateAction<unknown>> {
    let s = setters.get(key);
    if (!s) {
      s = (action: SetStateAction<unknown>) => {
        const prev = store.getState()[key];
        const next = typeof action === 'function' ? (action as (p: unknown) => unknown)(prev) : action;
        // React's bail-out: an identical value schedules no render.
        if (Object.is(prev, next)) return;
        store.setState({ [key]: next } as TerminalState);
      };
      setters.set(key, s);
    }
    return s;
  }

  return {
    store,
    slice<T>(key: TerminalKey, initial: T): [T, Dispatch<SetStateAction<T>>] {
      const state = store.getState();
      if (!Object.prototype.hasOwnProperty.call(state, key)) {
        // Registration happens during the first render: it must not schedule a render.
        silent = true;
        try { store.setState({ [key]: initial } as TerminalState); } finally { silent = false; }
        // Registration happens inside the render that is reading the state: it is part of it.
        rendered = store.getState();
      }
      return [store.getState()[key] as T, setterFor(key) as Dispatch<SetStateAction<T>>];
    },
    markRendered() { rendered = store.getState(); },
    markCommitted() { committed = rendered; },
    changedSinceCommit() {
      const cur = store.getState();
      if (cur === committed) return false;
      for (const k of Object.keys(cur) as TerminalKey[]) if (!Object.is(cur[k], committed[k])) return true;
      return false;
    },
    getSlice(name: TerminalSliceName): Record<string, unknown> {
      const state = store.getState();
      const out: Record<string, unknown> = {};
      for (const key of TERMINAL_SLICES[name]) {
        if (Object.prototype.hasOwnProperty.call(state, key)) out[key] = state[key as TerminalKey];
      }
      return out;
    },
  };
}
