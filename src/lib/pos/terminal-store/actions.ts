/**
 * M22 POS-STORE — every request the POS terminal makes, as one typed action each.
 *
 * EXTRACT, DON'T REWRITE. The terminal page held 60 `fetch(` calls inline. Each action here IS the
 * fetch it replaced: same URL, same method, same headers, same body, and it returns the very
 * promise `fetch` returned.
 *
 * THREE RULES, AND WHY:
 *  - NOT `async`. An async wrapper adds promise ticks and turns a synchronous throw into a
 *    rejection, so two requests could finish in a different order from before. A plain function
 *    returning fetch(...) cannot change timing.
 *  - NO error handling here. What a 4xx, a 5xx or a dropped connection means differs per call — a
 *    failed loyalty deduction shouts, a failed layout save whispers — and that decision stays at the
 *    call site, unchanged. An action that swallowed an error would hide a money problem.
 *    (POS-1: the lists the till opens with go through `remembered`, which is the same fetch and falls back
 *    to the last saved answer only when there is no answer at all. See lib/pos/till-memory.ts.)
 *  - NO state. Actions do not touch the store; the handlers do, in the order they always did.
 *
 * SALE PATH: nothing here may be awaited before the receipt is on screen. processSale() shows the
 * receipt and clears the cart first and calls `sendSale` afterwards — asserted, with a server that
 * never answers, in terminal-actions.test.ts.
 *
 * Request bodies are typed; responses are the plain `Response`, read at the call site as before.
 */
import { remembered } from '@/lib/pos/till-memory';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** One request with a JSON body. Key order in `body` is the order sent. */
function send(url: string, method: 'POST' | 'PATCH', body: unknown): Promise<Response> {
  return fetch(url, { method, headers: { ...JSON_HEADERS }, body: JSON.stringify(body) });
}

type Id = string;
type Maybe<T> = T | null | undefined;

/* ─── Request bodies ─────────────────────────────────────────────── */
export interface ParkSaleRequest { label: string | undefined; items: unknown[]; customer_id: Id | null; subtotal: number; total: number }
export interface LaybyRequest {
  /** POS-2 — made on the till, so pressed twice is one layby. */
  id: Id; deposit_method: 'cash' | 'card';
  customer_id: Id; deposit_cents: number; paid_cents: number; total_cents: number;
  due_date: string; notes: string | null;
  items: Array<{ product_id: Id; product_name: string; qty: number; unit_price: number }>;
  status: 'active';
}
export interface KdsFireRequest { sale_id: Id; outlet_id: Id | null; table_label: string | null }
export interface LoyaltyEarnRequest { sale_id: Id; customer_id: Id; business_id: Id; sale_total: number }
export interface LoyaltyRedeemRequest {
  customer_id: Id; sale_id: Id; type: 'redeem';
  points_delta: number; stamps_delta: number; reward_redeemed: Maybe<string>;
  /** Set for a reward bought with points: the server then reads the price from the rule itself. */
  rule_id: Maybe<string>;
}
export interface PreloadSpendRequest { customer_id: Id; amount: number; sale_id: Id }
export interface CommissionRequest {
  business_id: Id; sale_id: Id; pos_user_name: string; rule_id: Id;
  sale_total_cents: number; commission_rate: number; commission_cents: number;
}
export interface ProductBatchRequest {
  business_id: Id | null; product_id: Id; expiry_date: string;
  quantity_received: number; quantity_remaining: number; expiry_tracked: boolean; source: 'pos_sale';
}
export interface PriceOverrideRequest {
  product_id: Id; product_name: string; original_unit_price: number; new_unit_price: number; reason: Maybe<string>;
}
export interface MissedDemandRequest {
  business_id: Id | null; product_name: string; estimated_quantity_wanted: number;
  customer_note: string | undefined; logged_by: 'pos_terminal';
}

export const terminalActions = {
  /* ─── Sale and what follows it ─────────────────────────────────── */
  /** The sale. `body` is serialised by processSale BEFORE the cart is cleared, so it is a string. */
  sendSale: (body: string) => fetch('/api/pos/sale', { method: 'POST', headers: { ...JSON_HEADERS }, body }),
  /** One sale with its lines, for the refund window. The refund itself is ReturnModal → /api/pos/returns. */
  loadSale: (id: Id) => fetch(`/api/pos/sales/${id}`),
  fireKitchenTicket: (body: KdsFireRequest) => send('/api/pos/kds/auto-fire', 'POST', body),
  earnLoyalty: (body: LoyaltyEarnRequest) => send('/api/loyalty/earn', 'POST', body),
  redeemLoyalty: (body: LoyaltyRedeemRequest) => send('/api/pos/loyalty/redeem', 'POST', body),
  spendPreload: (body: PreloadSpendRequest) => send('/api/loyalty/preload/spend', 'POST', body),
  loadCommissionRules: (businessId: Id) => fetch('/api/pos/commission-rules?business_id=' + businessId),
  recordCommission: (body: CommissionRequest) => send('/api/pos/commissions', 'POST', body),
  checkGiftCard: (code: string) => fetch(`/api/pos/payments/gift-card?code=${encodeURIComponent(code)}`),
  recordShares: (body: { sale_id: Id; paid: true; group_id: Id | null; splits: unknown[] }) => send('/api/pos/splits', 'POST', body),
  searchSales: (q: string) => fetch(`/api/pos/sales?q=${encodeURIComponent(q)}&limit=10`),
  emailReceipt: (body: { sale_id: Id; email: string }) => send('/api/pos/email-receipt', 'POST', body),
  syncOfflineSales: (body: { sales: unknown[]; business_id: Id | null }) => send('/api/pos/sync-offline', 'POST', body),
  recordPriceOverride: (body: PriceOverrideRequest) => send('/api/pos/cart-line-actions', 'POST', body),
  completeScanAndGo: (body: { token: string; id_confirmed: boolean }) => send('/api/pos/scan-and-go/complete', 'POST', body),

  /* ─── Parked sales and laybys ──────────────────────────────────── */
  loadParked: () => remembered('/api/pos/park'),
  parkSale: (body: ParkSaleRequest) => send('/api/pos/park', 'POST', body),
  deleteParked: (id: Id) => fetch(`/api/pos/park?id=${id}`, { method: 'DELETE' }),
  createLayby: (body: LaybyRequest) => send('/api/pos/laybys', 'POST', body),

  /* ─── Register and staff ───────────────────────────────────────── */
  loadRegister: () => remembered('/api/pos/sessions'),
  loadRegisterAgain: () => remembered('/api/pos/sessions?back=1', '/api/pos/sessions'),
  openRegister: (body: { opening_float: number; outlet_id: Id | null; id: Id; opened_at: string }) => send('/api/pos/sessions', 'POST', body),
  closeRegister: (body: { session_id: Id; closing_float: number; closed_at: string } | { session_id: Id; settle: 'use_this_count' | 'count_again'; seen_closed_at: string | null; manager_token?: string }) => send('/api/pos/sessions', 'PATCH', body),
  /** What the till answers for later: the drawer opened without a sale, a cash count not used. See register-outbox.ts. */
  writeDown: (body: Record<string, unknown>) => send('/api/pos/audit-log', 'POST', body),
  switchCashier: (body: { session_id: Id; cashier_name: string }) => send('/api/pos/sessions', 'PATCH', body),
  clock: (mode: 'in' | 'out', body: { pin: string }) =>
    send(mode === 'in' ? '/api/staff/timesheets/clock-in' : '/api/staff/timesheets/clock-out', 'POST', body),
  loadMyPermissions: () => remembered('/api/pos/users/me-permissions'),

  /* ─── Catalogue ────────────────────────────────────────────────── */
  loadProducts: () => remembered('/api/pos/products'),
  setProductPrice: (body: { id: Id; price: number }) => send(`/api/pos/products?id=${body.id}`, 'PATCH', body),
  setAvailability: (body: { product_id: Id; sold_out: boolean }) => send('/api/pos/products/availability', 'PATCH', body),
  loadModifierGroups: (ids: string) => remembered(`/api/pos/product-modifier-groups/bulk?product_ids=${ids}`, '/api/pos/product-modifier-groups/bulk'),
  loadProductModifiers: (productId: Id) => remembered(`/api/pos/products/${productId}/modifiers`),
  loadVariants: (productId: Id) => remembered(`/api/pos/variants?product_id=${productId}`),
  loadProductBatches: (productId: Id, businessId: Id) =>
    fetch(`/api/pos/product-batches?product_id=${productId}&business_id=${businessId}`),
  decrementBatch: (batchId: Id, body: { qty: number }) => send(`/api/pos/product-batches/${batchId}/decrement`, 'POST', body),
  addProductBatch: (body: ProductBatchRequest) => send('/api/pos/product-batches', 'POST', body),
  lookupBarcode: (code: string) => fetch(`/api/products/barcode-lookup?barcode=${encodeURIComponent(code)}`),
  recordMissedDemand: (body: MissedDemandRequest) => send('/api/pos/missed-demand', 'POST', body),

  /* ─── Customers and the customer display ───────────────────────── */
  /** M103 — who may buy on account, their limit and what they owe. Asked only in a shop that has accounts. */
  loadAccounts: () => remembered('/api/pos/accounts?till=1'),
  loadCustomerPrices: (customerId: Id) => remembered(`/api/pos/customer-prices?customer_id=${customerId}`),
  searchCustomers: (q: string, businessId: Id | null) =>
    fetch(`/api/pos/customers?q=${encodeURIComponent(q)}${businessId ? '&business_id=' + businessId : ''}`),
  lookupLoyaltyCode: (body: { code: string }) => send('/api/pos/loyalty/scan-lookup', 'POST', body),
  loadLoyaltyConfig: () => remembered('/api/pos/loyalty/config'),
  suggestForDisplay: (body: { customer_id: Id; cart_items: Array<{ name: Maybe<string>; price: Maybe<number> }> }) =>
    send('/api/pos/display-suggestions', 'POST', body),
  decideDisplaySuggestion: (body: { id: Id; decision: 'approved' | 'rejected' }) => send('/api/pos/display-suggestions', 'PATCH', body),

  /* ─── Terminal settings, hardware, orders, Aria ────────────────── */
  loadSettings: () => remembered('/api/pos/settings'),
  loadReceiptTemplates: () => remembered('/api/pos/receipt-templates'),
  loadEnterprisePolicies: () => remembered('/api/pos/enterprise-policies'),
  loadEodMarkdown: () => remembered('/api/pos/eod-markdown'),
  loadSurchargeRules: () => remembered('/api/pos/surcharge-rules'),
  loadHardwareDevices: () => remembered('/api/pos/hardware-devices'),
  loadLayoutPreferences: () => remembered('/api/pos/layout-preferences'),
  saveProductGridOrder: (body: { product_grid_order: Record<string, string[] | null> | null }) =>
    send('/api/pos/layout-preferences', 'PATCH', body),
  loadPendingOnlineOrders: () => fetch('/api/pos/online-orders?status=pending&limit=10'),
  setOnlineOrderStatus: (id: Id, body: { status: 'confirmed' }) => send(`/api/pos/online-orders/${id}`, 'PATCH', body),
  suggestProducts: (body: { cart_item_ids: Id[] }) => send('/api/aria/pos-suggestions', 'POST', body),
  askAria: (body: { message: string; business_id: Id; pos_user_id?: Id | null }) => send('/api/aria/pos-chat', 'POST', body),
};
