'use client';
import { isGstFree, useDaySurcharge } from '@/components/pos/useDaySurcharge';
import { DAY_SKU } from '@/lib/pos/sale-lines';
import { remembered } from '@/lib/pos/till-memory';
import { useScaleLabels } from '@/components/pos/useScaleLabels';
import type { LabelProduct } from '@/lib/pos/scale-label';
import { isSoldOut } from '@/lib/products/availability';
import { useState, useEffect, useCallback, useMemo, useRef, Suspense, lazy } from 'react';
import { useCustomerPrices } from '@/components/pos/useCustomerPrices';
import { HouseAccountPay, useHouseAccounts } from '@/components/pos/HouseAccount';
import { sentPrice, type CartPrice, type PriceKind } from '@/lib/pos/customer-price';
import MobileCustomer, { type MobileBuyer } from '@/components/pos/MobileCustomer';
import { dueNow, readyToSend, sellFromPhone, wasRefused, RETRY_MS } from '@/lib/pos/phone-sale';
import { isMobileDevice, hasCameraSupport } from '@/lib/mobile-detect';
import { saveProductsToCache, loadProductsFromCache, readQueue, writeQueue, settledQueue, syncableSales, stuckSales, whyKept, offlineIdempotencyKey, MAX_SYNC_ATTEMPTS } from '@/lib/pos-offline';

// Lazy-load ZXing — never loads server-side or until user opens camera
const BarcodeScanner = lazy(() => import('@/components/pos/BarcodeScanner'));

/* ─── Types ─────────────────────────────────────────────────────── */
interface CartItem {
  id:          string;
  /** The product, when the line has an id of its own (a scale label). */
  product_id?: string;
  name:        string;
  price_cents: number;
  quantity:    number;
  barcode?:    string;
  sku?:        string;
  /** Dollars. Only there when a price set for somebody, or for everyone for a while, is charged. */
  price_base?: number; price_why?: string; price_kind?: PriceKind;
}
type PricedItem = CartPrice & { of: CartItem };

interface SessionInfo {
  id:        string;
  opened_by: string | null;
  status:    string;
}

type ViewState = 'cart' | 'scanning' | 'payment' | 'receipt';

type AppMode = 'sell' | 'stocktake' | 'order' | 'receive' | 'replenish' | 'price' | 'expiry'

type InventoryItem = {
  expiry_date?: string
  product_id:      string
  product_name:    string
  barcode?:        string
  sku?:            string
  current_stock:   number
  qty_backroom:    number
  shelf_capacity:  number | null
  scanned_qty:     number
  unit_cost_cents: number
  cost_price?:     number | null
  price?:          number
  note?:           string
}

type ScannedProduct = Record<string, any> & {
  qty_backroom?: number | null
  shelf_capacity?: number | null
  expiry_date?: string | null
  cost_price?: number | null
  price?: number
}

/* ─── Helpers ────────────────────────────────────────────────────── */
function fmt(cents: number): string {
  return `A$${(cents / 100).toFixed(2)}`;
}

function roundToFiveCents(cents: number): number {
  return Math.round(cents / 5) * 5;
}

/* ─── Spinner ────────────────────────────────────────────────────── */
function Spinner() {
  return <div className="w-6 h-6 rounded-full border-2 border-white/30 border-t-white animate-spin" />;
}

/* ─── Main page ──────────────────────────────────────────────────── */
export default function MobileTerminal() {
  const [businessId,   setBusinessId]   = useState<string | null>(null);
  const [businessName, setBusinessName] = useState('AriaPOS');
  const [view,         setView]         = useState<ViewState>('cart');
  const [cart,         setCart]         = useState<CartItem[]>([]);
  const [session,      setSession]      = useState<SessionInfo | null>(null);
  const [offlineCount, setOfflineCount] = useState(0);
  const [notFound,     setNotFound]     = useState<string | null>(null);
  const [processing,   setProcessing]   = useState(false);
  const [payMethod,    setPayMethod]    = useState<'cash' | 'eftpos' | 'account'>('eftpos');
  const [cashTendered, setCashTendered] = useState('');
  const [saleResult,   setSaleResult]   = useState<{ ref: string; offline: boolean; total: number; change: number; how: string } | null>(null);
  const [syncMsg,      setSyncMsg]      = useState('');

  const [appMode,       setAppMode]       = useState<AppMode>('sell')
  const [invSession,    setInvSession]    = useState<{ id: string } | null>(null)
  const [invItems,      setInvItems]      = useState<InventoryItem[]>([])
  const [invScanning,   setInvScanning]   = useState(false)
  const [invSubmitting, setInvSubmitting] = useState(false)
  const [invDone,       setInvDone]       = useState(false)
  const [invMsg,        setInvMsg]        = useState('')
  const [invCurrent,    setInvCurrent]    = useState<ScannedProduct | null>(null)
  const [invBarcode,    setInvBarcode]    = useState('')
  const [invQty,        setInvQty]        = useState(1)
  const [invQtyBack,    setInvQtyBack]    = useState(0)
  const [invExpiry,     setInvExpiry]     = useState('')
  const [invNotFound,   setInvNotFound]   = useState(false)
  const [invExternal,   setInvExternal]   = useState<{name?:string;brand?:string}|null>(null)
  const [invCreating,   setInvCreating]   = useState(false)
  const [newName,       setNewName]       = useState('')
  const [newPrice,      setNewPrice]      = useState('')
  const [newCost,       setNewCost]       = useState('')
  const [newShelf,      setNewShelf]      = useState('')
  const [invLoading,    setInvLoading]    = useState(false)
  // MS-PRICE — the same one function the main till charges by (lib/pos/customer-price.ts). Nothing at all in a shop with no such prices.
  const [buyer, setBuyer] = useState<MobileBuyer | null>(null);
  const priced = useMemo<PricedItem[]>(() => {
    const saved = new Map(((cart.length ? loadProductsFromCache()?.products ?? [] : []) as Array<{ id: string; is_weight_based?: boolean; builder_type?: string | null }>).map(p => [p.id, p]));
    return cart.map(i => { const p = saved.get(i.product_id ?? i.id), shelf = i.price_base ?? i.price_cents / 100;
      return { of: i, product: { id: i.product_id ?? i.id, price: shelf, is_weight_based: !!p?.is_weight_based || i.id.includes('|'), builder_type: p?.builder_type }, unitPrice: i.price_cents / 100, qty: i.quantity, ...(i.price_base !== undefined ? { price_base: i.price_base, price_why: i.price_why, price_kind: i.price_kind } : {}) }; });
  }, [cart]);
  const prices = useCustomerPrices<PricedItem>({
    cart: priced, customer: buyer, load: id => remembered(`/api/pos/customer-prices?customer_id=${id}`), say: text => { setSyncMsg(text); setTimeout(() => setSyncMsg(''), 6000); },
    setCart: next => setCart(next.map(l => { const { price_base: _b, price_why: _w, price_kind: _k, ...plain } = l.of; return { ...plain, price_cents: Math.round(l.unitPrice * 100), ...(l.price_base !== undefined ? { price_base: l.price_base, price_why: l.price_why, price_kind: l.price_kind } : {}) }; })),
  });
  // MS-BOOK (M103) — on account, by the same function as the main till.
  const [hasAccounts, setHasAccounts] = useState(false), accountToken = useRef<string | null>(null);
  useEffect(() => { remembered('/api/pos/settings').then(r => (r.ok ? r.json() : null)).then(d => setHasAccounts(!!d?.till?.accounts)).catch(e => console.warn('[non-fatal] accounts not known', e)); }, []);
  const house = useHouseAccounts({ on: hasAccounts, customerId: buyer?.id ?? null, load: () => remembered('/api/pos/accounts?till=1'), sales: null,
    unsent: () => readQueue().filter(q => q.body.payment_method === 'account').map(q => ({ ref: q.ref, customerId: q.body.customer_id ?? null, cents: Math.round(q.body.total_amount * 100) })) });
  const day = useDaySurcharge(null);
  const scaleLabels = useScaleLabels();
  useEffect(() => { remembered('/api/pos/enterprise-policies').then(r => (r.ok ? r.json() : null)).then(d => { if (d) scaleLabels.take(d.policies); }).catch(e => console.warn('[non-fatal] scale label layout', e)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Bootstrap ────────────────────────────────────────────────── */
  useEffect(() => {
    // Load business info + products cache
    (async () => {
      try {
        const r = await remembered('/api/pos/products');
        if (r.ok) {
          const d = await r.json();
          prices.take(d);
          if (d.business_id)   setBusinessId(d.business_id);
          if (d.business_name) setBusinessName(d.business_name);
          if (d.products)      saveProductsToCache(d.products);
        }
      } catch {
        // Use cache
        const cached = loadProductsFromCache();
        if (cached?.products?.length) {
          // extract business name from cache not possible, keep default
        }
      }

      // Load session (also re-triggered by businessId useEffect below)
      try {
        const r = await fetch('/api/pos/sessions');
        if (r.ok) {
          const d = await r.json();
          setSession(d.openSession ?? null);
        }
      } catch { /* offline */ }

      // Offline queue count
      setOfflineCount(readQueue().length);

      // Attempt to sync any queued offline sales
      await syncOfflineQueue();
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { remembered('/api/pos/surcharge-rules').then(r => r.json()).then(d => day.take(d)).catch(() => {}); }, [businessId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-fetch open session once businessId is resolved (session query is server-side auth'd)
  useEffect(() => {
    if (!businessId) return;
    fetch('/api/pos/sessions')
      .then(r => r.json())
      .then(d => setSession(d.openSession ?? null))
      .catch(() => {});
  }, [businessId]);

  // POS-OFFLINE-1a — THE QUEUE NOW DROPS ONLY WHAT THE SERVER CONFIRMS.
  //
  // This used to be `if (d.synced > 0) clearOfflineQueue()`: one success in a batch of ten cleared
  // all ten, and the nine that failed ceased to exist — no row, no retry, no trace. A partial
  // failure is now the normal case the code is built around, not an edge it ignores.
  const syncing = useRef(false), nextTry = useRef(0);
  async function syncOfflineQueue(byItself = false) {
    if (syncing.current) return;
    syncing.current = true; nextTry.current = Date.now() + RETRY_MS;
    try { await sendKept(byItself); } finally { syncing.current = false; }
  }
  // TILL-STALL — the receipt says a kept sale goes by itself. It went only when this page was opened or somebody pressed "Sync now".
  const syncRef = useRef(syncOfflineQueue); syncRef.current = syncOfflineQueue;
  useEffect(() => {
    const go = () => { if (dueNow(syncableSales(readQueue())).length) void syncRef.current(true); };
    const tick = setInterval(() => { if (Date.now() >= nextTry.current && navigator.onLine !== false) go(); }, 5_000);
    window.addEventListener('online', go);
    return () => { clearInterval(tick); window.removeEventListener('online', go); };
  }, []);
  async function sendKept(byItself: boolean) {
    const queue = byItself ? dueNow(readQueue()) : readyToSend(readQueue());
    const sendable = syncableSales(queue);
    if (sendable.length === 0) {
      // Nothing sendable does not mean nothing queued — exhausted items are still here.
      setOfflineCount(readQueue().length);
      return;
    }
    try {
      const r = await fetch('/api/pos/sync-offline', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ sales: sendable, business_id: businessId }),
      });
      // 207 is a PARTIAL success and must still be processed — `r.ok` alone would discard the
      // per-item results and leave confirmed sales queued forever, re-sending them every round.
      if (!r.ok && r.status !== 207) return;
      const d = await r.json() as { synced?: string[]; failed?: Array<{ ref: string; reason: string }> };
      const synced = Array.isArray(d.synced) ? d.synced : [];
      const failed = Array.isArray(d.failed) ? d.failed : [];

      // A sale rung up while this was on its way is in the list now too: it stays.
      const next = settledQueue(queue, synced, failed);
      writeQueue(next);
      wasRefused(next, failed.map(f => f.ref));
      setOfflineCount(next.length);

      const stuck = stuckSales(next).length;
      if (synced.length > 0) {
        setSyncMsg(`✓ ${synced.length} offline sale${synced.length > 1 ? 's' : ''} synced`);
      }
      if (failed.length > 0) {
        // Named plainly. The owner is told the sale is still held, never that it is gone.
        setSyncMsg(`⚠ ${failed.length} sale${failed.length > 1 ? 's' : ''} could not sync — still saved, will retry`);
      }
      if (stuck > 0) {
        setSyncMsg(whyKept(next) ?? `⚠ ${stuck} sale${stuck > 1 ? 's' : ''} stuck after ${MAX_SYNC_ATTEMPTS} tries — still saved. Show this to support.`);
      }
      if (synced.length || failed.length) setTimeout(() => setSyncMsg(''), 6000);
    } catch { /* still offline — the queue is untouched, which is the correct outcome */ }
  }

  /** TILL-FIX-1 P1 — a sold-out item is not added; what is already in the cart is left alone. */
  function soldOutStop(p: Record<string, unknown>): boolean {
    if (!isSoldOut(p as { status?: string | null })) return false;
    setSyncMsg(`${String(p.name)} is marked sold out`); setTimeout(() => setSyncMsg(''), 4000);
    setView('cart');
    return true;
  }

  /* ── Barcode scan handler ─────────────────────────────────────── */
  const handleScan = useCallback(async (barcode: string) => {
    setNotFound(null);

    // POS-2 — a scale label is read from the saved list, so it works offline too. An exact barcode comes first.
    const saved = (loadProductsFromCache()?.products ?? []) as unknown as Array<LabelProduct & Record<string, unknown>>;
    if (!saved.some(p => p.barcode === barcode || p.sku === barcode) && scaleLabels.handle(barcode, saved,
      p => { if (!soldOutStop(p)) addToCart({ ...p, cart_id: `${p.id}|${p.name}` }); },
      text => { setSyncMsg(text); setTimeout(() => setSyncMsg(''), 6000); })) { setView('cart'); return; }

    // 1. Try server API
    try {
      const url = `/api/pos/products/scan?barcode=${encodeURIComponent(barcode)}${businessId ? `&business_id=${businessId}` : ''}`;
      const r = await fetch(url);
      if (r.ok) {
        const { product } = await r.json();
        if (product) { if (soldOutStop(product)) return; addToCart(product); setView('cart'); return; }
      }
    } catch { /* offline — fall through */ }

    // 2. Offline cache fallback
    const cached = loadProductsFromCache();
    if (cached?.products) {
      const found = cached.products.find((p: Record<string, unknown>) =>
        p.barcode === barcode || p.sku === barcode
      );
      if (found && soldOutStop(found)) return;
      if (found) { addToCart(found as Record<string, unknown>); setView('cart'); return; }
    }

    // 3. Not found
    setNotFound(barcode);
    setView('cart');
  }, [businessId]); // eslint-disable-line react-hooks/exhaustive-deps

  const addToCart = useCallback((product: Record<string, unknown>) => {
    // A weighed item is its own line: two pieces of ham are not two of the first piece.
    const id    = (product.cart_id ?? product.id) as string;
    const price = typeof product.price === 'number' ? product.price : parseFloat(product.price as string) || 0;
    setCart(prev => {
      const existing = prev.find(i => i.id === id);
      if (existing) return prev.map(i => i.id === id ? { ...i, quantity: i.quantity + 1 } : i);
      return [...prev, {
        id,
        product_id:  product.id as string,
        name:        product.name as string,
        price_cents: Math.round(price * 100),
        quantity:    1,
        barcode:     product.barcode as string | undefined,
        sku:         product.sku as string | undefined,
      }];
    });
  }, []);

  const updateQty = (id: string, delta: number) => {
    setCart(prev =>
      prev.map(i => i.id === id ? { ...i, quantity: Math.max(0, i.quantity + delta) } : i)
          .filter(i => i.quantity > 0)
    );
  };

  /* ── Calculations ─────────────────────────────────────────────── */
  const subtotalCents = cart.reduce((s, i) => s + i.price_cents * i.quantity, 0);
  // POS-2 — weekend or public-holiday surcharge, off unless the owner turned the day on. GST-free items are looked up in the saved list.
  const freeIds       = new Set(day.now ? ((loadProductsFromCache()?.products ?? []) as Array<{ id: string; gst_exempt?: boolean | null; tax_rate?: number | null }>).filter(isGstFree).map(p => p.id) : []);
  const dayExtra      = day.linesFor(cart.map(i => ({ total: (i.price_cents * i.quantity) / 100, gstFree: freeIds.has(i.product_id ?? i.id) })));
  const dayItems      = dayExtra.map((l, n) => ({ product_id: 'custom-day-' + n, product_name: l.name, product_sku: DAY_SKU, quantity: 1, unit_price: l.amount, tax_rate: l.gstFree ? 0 : 10, discount_percent: 0, line_total: l.amount }));
  const totalCents    = subtotalCents + dayExtra.reduce((c, l) => c + Math.round(l.amount * 100), 0);
  const gstCents      = Math.round(subtotalCents - subtotalCents / 1.1 + dayExtra.reduce((c, l) => c + (l.gstFree ? 0 : (l.amount - l.amount / 1.1) * 100), 0));
  const roundedTotal  = payMethod === 'cash' ? roundToFiveCents(totalCents) : totalCents;
  const tenderedCents = Math.round(parseFloat(cashTendered || '0') * 100);
  const changeCents   = payMethod === 'cash' && tenderedCents >= roundedTotal
    ? tenderedCents - roundedTotal : 0;

  const asSent = (i: CartItem): CartPrice => ({ product: { id: i.id, price: 0 }, unitPrice: i.price_cents / 100, qty: i.quantity, price_base: i.price_base, price_why: i.price_why, price_kind: i.price_kind });
  /* ── Complete sale ────────────────────────────────────────────── */
  async function completeSale() {
    if (!cart.length || processing) return;
    setProcessing(true);

    const salePayload = {
      business_id:           businessId ?? undefined,
      session_id:            session?.id ?? null,
      items:                 cart.map(i => ({
        product_id:           i.id.startsWith('custom') ? undefined : i.product_id ?? i.id,
        product_name:         i.name,
        quantity:             i.quantity,
        unit_price_cents:     i.price_cents,
        discount_cents:       0,
        total_cents:          i.price_cents * i.quantity,
      })),
      subtotal_cents:        subtotalCents,
      discount_cents:        0,
      tax_cents:             gstCents,
      total_cents:           totalCents,
      payment_method:        payMethod,
      payment_tendered_cents: tenderedCents || totalCents,
      change_cents:          changeCents,
      status:                'completed',
      source:                'mobile',
    };

    // TILL-FIX-1 P3 — minted before the first try and sent with it, with the same key the queue replays
    // under. A sale the server saved but could not answer for is then found, not recorded again.
    const offlineRef = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : `offline-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    // POS-OFFLINE-1a — QUEUE THE REQUEST WE COULD NOT SEND, VERBATIM.
    //
    // The old call stored `total_amount` and dollar-denominated items while the server read
    // `total_cents`, `subtotal_cents`, `tax_cents` and `unit_price_cents`. Every one of those
    // arrived undefined, `undefined / 100` is NaN, NaN serialises to null, and pos_sales
    // .total_amount is NOT NULL — so every offline sale failed its insert and the swallow hid it.
    // That is why `synced_from_offline = true` matched 0 rows in production: the offline path had
    // never once worked. Storing the exact /api/pos/sale body removes the second format entirely.
    const onAccount = payMethod === 'account' ? buyer : null;
    const offline = (await sellFromPhone({
      ref: offlineRef, keyed: !!businessId,
      send: () => fetch('/api/pos/sale', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          ...(businessId ? { idempotency_key: offlineIdempotencyKey(businessId, offlineRef) } : {}),
          business_id:    businessId,
          session_id:     session?.id ?? null,
          items:          cart.map(i => ({
            product_id:       i.product_id ?? i.id,
            product_name:     i.name,
            quantity:         i.quantity,
            unit_price:       i.price_cents / 100,
            tax_rate:         10,
            discount_percent: 0,
            line_total:       (i.price_cents * i.quantity) / 100,
            ...sentPrice(asSent(i)),
          })).concat(dayItems as never[]),
          ...(buyer ? { customer_id: buyer.id } : {}),
          payment_method: payMethod,
          ...(payMethod === 'account' && accountToken.current ? { account_manager_token: accountToken.current } : {}),
          subtotal:       totalCents / 100,
          tax_amount:     gstCents / 100,
          discount_amount: 0,
          total_amount:   totalCents / 100,
          cash_tendered:  payMethod === 'cash' ? tenderedCents / 100 : null,
          change_given:   payMethod === 'cash' ? changeCents / 100 : null,
        }),
      }),
      body: {
        business_id:     businessId,
        session_id:      session?.id ?? null,
        items:           cart.map(i => ({
          product_id:       i.product_id ?? i.id,
          product_name:     i.name,
          quantity:         i.quantity,
          unit_price:       i.price_cents / 100,
          line_total:       (i.price_cents * i.quantity) / 100,
          tax_rate:         10,
          discount_percent: 0,
          ...sentPrice(asSent(i)),
        })).concat(dayItems as never[]),
        payment_method:  payMethod,
        subtotal:        totalCents / 100,
        tax_amount:      gstCents / 100,
        discount_amount: 0,
        total_amount:    totalCents / 100,
        cash_tendered:   payMethod === 'cash' ? tenderedCents / 100 : null,
        change_given:    payMethod === 'cash' ? changeCents / 100 : null,
        customer_id:     buyer?.id ?? null,
      },
      savedLate: () => {
        setOfflineCount(readQueue().length);
        if (onAccount) house.sold(onAccount.id, totalCents, offlineRef);
        setSaleResult(now => now?.ref === offlineRef ? { ...now, offline: false } : now);
      },
    })) === 'kept';
    setOfflineCount(readQueue().length);

    if (payMethod === 'account' && buyer && !offline) house.sold(buyer.id, totalCents, offlineRef);
    accountToken.current = null;
    setSaleResult({ ref: offlineRef, offline, total: totalCents, change: changeCents, how: payMethod === 'account' ? 'On account' : payMethod.toUpperCase() });
    setCart([]); setBuyer(null); if (payMethod === 'account') setPayMethod('eftpos');
    setCashTendered('');
    setView('receipt');
    setProcessing(false);
  }

  /* ── switchMode ──────────────────────────────────────────────── */
  const switchMode = useCallback(async (mode: AppMode) => {
    if (mode === appMode) return
    if (invItems.length > 0 && !invDone && appMode !== 'price' && !window.confirm('Leave without saving what you scanned?')) return
    setAppMode(mode)
    setInvItems([])
    setInvSession(null)
    setInvDone(false)
    setInvCurrent(null); setInvBarcode(''); setInvQty(1); setInvQtyBack(0)
    setInvExpiry(''); setInvNotFound(false); setInvExternal(null); setInvCreating(false)

    setInvMsg('')
    // Replenish and expiry save straight to the product on Submit; only these three are kept as a session.
    if (mode === 'stocktake' || mode === 'order' || mode === 'receive') {
      try {
        const sessionType = mode === 'stocktake' ? 'count'
          : mode === 'order' ? 'order' : 'receive'
        const r = await fetch('/api/pos/mobile-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ business_id: businessId, session_type: sessionType }),
        })
        const d = await r.json()
        if (r.ok) setInvSession({ id: d.session?.id ?? d.id })
        else setInvMsg('This could not be started. Go back and open it again.')
      } catch (err) { console.error('[switchMode] network error:', err); setInvMsg('No connection. Go back and open it again.') }
    }
  }, [appMode, businessId, invItems.length, invDone])

  /* ── handleInventoryScan ─────────────────────────────────────── */
  const handleInventoryScan = useCallback(async (barcode: string) => {
    setInvScanning(false)
    setInvLoading(true)
    setInvCurrent(null); setInvBarcode(barcode); setInvQty(1)
    setInvNotFound(false); setInvExternal(null); setInvCreating(false)
    setNewName(''); setNewPrice(''); setNewCost(''); setNewShelf('')

    let product: ScannedProduct | null = null
    let external: {name?:string;brand?:string} | null = null
    try {
      const url = `/api/pos/products/scan?barcode=${encodeURIComponent(barcode)}${businessId ? `&business_id=${businessId}` : ''}`
      const r = await fetch(url)
      if (r.ok) {
        const d = await r.json()
        product = d.product ?? null
        external = d.external ?? null
      }
    } catch (e) { console.error('[silent-catch]', e) }

    if (!product) {
      const cached = loadProductsFromCache()
      product = cached?.products?.find((p: any) => p.barcode === barcode || p.sku === barcode) ?? null
    }

    setInvLoading(false)

    if (!product) {
      setInvNotFound(true)
      setInvExternal(external)
      if (external?.name) setNewName(external.name)
      return
    }

    setInvCurrent(product)
    setInvQtyBack(product.qty_backroom ?? 0)
    if (product.expiry_date) setInvExpiry(product.expiry_date)

    // Price mode: no confirm needed, just show card
    // Other modes: wait for confirm
  }, [businessId, appMode]) // eslint-disable-line react-hooks/exhaustive-deps

  function confirmInvScan() {
    if (!invBarcode) return
    const product = invCurrent

    // TILL-EIGHT-1 — nothing is written per scan. Submit applies the whole list once, so − and + on the list count too.
    if (appMode !== 'price') {
      setInvItems(prev => {
        const existing = prev.find(i => i.product_id === (product?.id ?? invBarcode))
        const entry: InventoryItem = {
          product_id:      product?.id ?? invBarcode,
          product_name:    product?.name ?? `Unknown (${invBarcode})`,
          barcode:         product?.barcode,
          sku:             product?.sku,
          current_stock:   product?.stock_quantity ?? 0,
          qty_backroom:    appMode === 'replenish' ? invQtyBack : product?.qty_backroom ?? 0,
          expiry_date:     appMode === 'expiry' ? invExpiry : undefined,
          shelf_capacity:  product?.shelf_capacity ?? null,
          scanned_qty:     invQty,
          unit_cost_cents: Math.round((product?.cost_price ?? 0) * 100),
          price:           product?.price,
          note:            appMode === 'expiry' ? invExpiry : appMode === 'replenish' ? `back:${invQtyBack}→${Math.max(0, invQtyBack - invQty)}` : undefined,
        }
        if (existing) return prev.map(i => i.product_id === entry.product_id ? { ...i, ...(appMode === 'expiry' ? { expiry_date: invExpiry, note: invExpiry } : {}), scanned_qty: i.scanned_qty + invQty } : i)
        return [entry, ...prev]
      })
    }

    // Continuous: clear card and reopen camera
    setInvCurrent(null); setInvBarcode(''); setInvQty(1); setInvQtyBack(0)
    setInvExpiry(''); setInvNotFound(false); setInvCreating(false)
    setInvScanning(true)
  }

  async function quickCreateProduct() {
    if (!businessId || !newName.trim()) return
    setInvLoading(true)
    const res = await fetch('/api/pos/products/quick-create', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        business_id: businessId, barcode: invBarcode, name: newName.trim(),
        price: parseFloat(newPrice) || 0, cost_price: parseFloat(newCost) || null,
        stock_quantity: 0, qty_backroom: invQtyBack, // Submit adds the scanned amount; it was counted here as well
        shelf_capacity: parseInt(newShelf) || null,
      }),
    })
    const d = await res.json()
    setInvCurrent(d.product); setInvNotFound(false); setInvCreating(false)
    setInvLoading(false)
  }

  /* ── submitInventorySession ──────────────────────────────────── */
  const submitInventorySession = useCallback(async () => {
    if (invItems.length === 0) return
    setInvSubmitting(true); setInvMsg('')

    if (appMode === 'replenish' || appMode === 'expiry') {
      // Moving stock from the back room to the floor does not change how much the shop has, only what is left out the back.
      const left: InventoryItem[] = []
      for (const i of invItems) {
        const patch = appMode === 'expiry' ? { expiry_date: i.expiry_date || null } : { qty_backroom: Math.max(0, (i.qty_backroom ?? 0) - i.scanned_qty) }
        const known = /^[0-9a-f-]{36}$/i.test(i.product_id) && (appMode !== 'expiry' || !!i.expiry_date)
        const r = known ? await fetch(`/api/pos/products/${i.product_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }).catch(() => null) : null
        if (!r?.ok) left.push(i)
      }
      if (left.length) { setInvItems(left); setInvMsg(`Not saved: ${left.map(i => i.product_name).slice(0, 5).join(', ')}.${left.length < invItems.length ? ' The rest are saved.' : ''}`) }
      else setInvDone(true)
      setInvSubmitting(false)
      return
    }
    if (!invSession) { setInvSubmitting(false); return }

    try {
      const patchRes = await fetch(`/api/pos/mobile-session?id=${invSession.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scanned_items: invItems }),
      })
      if (!patchRes.ok) {
        console.error('[submit] PATCH failed:', await patchRes.text())
        setInvMsg('Not saved. Please try again.')
        setInvSubmitting(false)
        return
      }
    } catch (err) {
      console.error('[submit] PATCH network error:', err)
      setInvMsg('No connection, so nothing was saved. Try again.')
      setInvSubmitting(false)
      return
    }

    try {
      const r = await fetch(`/api/pos/mobile-session/${invSession.id}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_id: businessId }),
      })
      const d = await r.json().catch(() => null)
      setInvMsg(d?.message ?? d?.error ?? '')
      if (r.ok) setInvDone(true)
      else console.error('[submit] submit failed:', d?.error)
    } catch (err) { console.error('[submit] submit network error:', err); setInvMsg('No connection. Check before you submit again.') }

    setInvSubmitting(false)
  }, [invSession, invItems, businessId, appMode])

  /* ══ SCANNER VIEW ════════════════════════════════════════════════ */
  if (view === 'scanning') {
    return (
      <Suspense fallback={
        <div className="fixed inset-0 bg-black flex items-center justify-center">
          <div className="text-center text-white">
            <Spinner />
            <p className="text-sm mt-3">Loading camera…</p>
          </div>
        </div>
      }>
        <BarcodeScanner
          isActive
          onScan={handleScan}
          onClose={() => setView('cart')}
        />
      </Suspense>
    );
  }

  /* ══ RECEIPT VIEW ════════════════════════════════════════════════ */
  if (view === 'receipt' && saleResult) {
    return (
      <div className="min-h-screen flex flex-col" style={{ background: '#0d0d14', fontFamily: "'Manrope',system-ui,sans-serif" }}>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <div className="w-20 h-20 rounded-full flex items-center justify-center mb-5"
            style={{ background: saleResult.offline ? '#F59E0B' : '#1D9E75' }}>
            <span className="text-white text-3xl font-bold">{saleResult.offline ? '⏳' : '✓'}</span>
          </div>
          <h2 className="text-white text-2xl font-bold mb-2">
            {saleResult.offline ? 'Sale saved offline' : 'Sale complete'}
          </h2>
          <p className="text-gray-400 text-sm mb-6">
            {saleResult.offline
              ? 'Will sync automatically when connected'
              : `${fmt(saleResult.total)} · ${saleResult.how}`}
          </p>

          {payMethod === 'cash' && saleResult.change > 0 && (
            <div className="w-full mb-5 p-4 rounded-2xl text-center"
              style={{ background: 'rgba(29,158,117,0.12)', border: '1px solid rgba(29,158,117,0.3)' }}>
              <p className="text-gray-400 text-sm mb-1">Change</p>
              <p className="text-[#1D9E75] text-4xl font-bold">{fmt(saleResult.change)}</p>
            </div>
          )}
        </div>

        <div className="p-4 pb-safe-bottom pb-6">
          <button onClick={() => { setSaleResult(null); setView('cart'); }}
            className="w-full py-5 rounded-2xl text-white font-bold text-lg"
            style={{ background: '#1D9E75' }}>
            New sale
          </button>
        </div>
      </div>
    );
  }

  /* ══ PAYMENT VIEW ════════════════════════════════════════════════ */
  if (view === 'payment') {
    const canCharge = payMethod === 'eftpos' ||
      (payMethod === 'cash' && tenderedCents >= roundedTotal);

    return (
      <div className="min-h-screen flex flex-col" style={{ background: '#0d0d14', fontFamily: "'Manrope',system-ui,sans-serif" }}>
        {/* Header */}
        <div className="flex items-center gap-3 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-4 flex-shrink-0"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.07)', background: '#13131a' }}>
          <button onClick={() => setView('cart')}
            className="p-2.5 rounded-xl"
            style={{ background: 'rgba(255,255,255,0.08)' }}>
            <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="white" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <h1 className="text-white font-semibold text-lg">Payment</h1>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Total */}
          <div className="text-center py-6">
            <p className="text-gray-400 text-sm mb-1">Amount due</p>
            <p className="text-white font-bold" style={{ fontSize: 52, lineHeight: 1 }}>{fmt(totalCents)}</p>
            <p className="text-gray-500 text-xs mt-2">Inc. GST {fmt(gstCents)}</p>
          </div>

          {/* Payment method */}
          <div className="grid grid-cols-2 gap-3">
            {([...(['eftpos', 'cash'] as const), ...(house.account ? ['account' as const] : [])]).map(m => (
              <button key={m} onClick={() => setPayMethod(m)}
                className="py-4 rounded-2xl font-semibold text-sm transition-all"
                style={{ background: payMethod === m ? '#1D9E75' : 'rgba(255,255,255,0.06)', border: payMethod === m ? 'none' : '1px solid rgba(255,255,255,0.1)', color: payMethod === m ? '#fff' : 'rgba(255,255,255,0.55)' }}>
                {m === 'eftpos' ? '💳 EFTPOS' : m === 'cash' ? '💵 Cash' : 'On account'}
              </button>
            ))}
          </div>

          {payMethod === 'account' && <div className="flex justify-center"><HouseAccountPay house={house} total={totalCents / 100} busy={processing} onPay={t => { accountToken.current = t; void completeSale(); }} /></div>}
          {/* Cash input */}
          {payMethod === 'cash' && (
            <div className="rounded-2xl p-4 space-y-3" style={{ background: '#13131a', border: '1px solid rgba(255,255,255,0.07)' }}>
              <p className="text-gray-400 text-sm">Rounded total: {fmt(roundedTotal)}</p>
              <div className="flex items-baseline gap-2">
                <span className="text-white text-2xl font-bold">A$</span>
                <input type="number" value={cashTendered} onChange={e => setCashTendered(e.target.value)}
                  inputMode="decimal" placeholder="0.00"
                  className="flex-1 text-white font-bold bg-transparent outline-none border-b-2 border-[#1D9E75] pb-1"
                  style={{ fontSize: 36 }}
                />
              </div>
              {cashTendered && changeCents >= 0 && (
                <div className="flex justify-between items-center">
                  <span className="text-gray-400 text-sm">Change</span>
                  <span className="text-[#1D9E75] text-2xl font-bold">{fmt(changeCents)}</span>
                </div>
              )}
              {/* Quick cash presets */}
              <div className="grid grid-cols-4 gap-2 pt-1">
                {[10, 20, 50, 100].map(a => (
                  <button key={a} onClick={() => setCashTendered(String(a))}
                    className="py-2.5 rounded-xl text-sm font-medium text-white"
                    style={{ background: 'rgba(255,255,255,0.09)' }}>
                    ${a}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {payMethod !== 'account' && <div className="p-4 pb-safe-bottom pb-6 flex-shrink-0">
          <button onClick={completeSale} disabled={!canCharge || processing}
            className="w-full py-5 rounded-2xl text-white font-bold text-xl disabled:opacity-40 flex items-center justify-center gap-3"
            style={{ background: '#1D9E75' }}>
            {processing ? <Spinner /> : (
              <>
                <span>{payMethod === 'eftpos' ? 'Charge EFTPOS' : 'Complete sale'}</span>
                <span className="opacity-75 text-lg">{fmt(totalCents)}</span>
              </>
            )}
          </button>
        </div>}
      </div>
    );
  }

  /* ══ INVENTORY MODES (stocktake / order / receive) ══════════════ */
  if (appMode !== 'sell') {
    const modeLabel = appMode === 'stocktake' ? 'Count Stock'
      : appMode === 'order' ? 'Build Order' : appMode === 'receive' ? 'Receive Stock'
      : appMode === 'replenish' ? 'Replenish' : appMode === 'price' ? 'Price Check' : 'Expiry Dates'
    const modeIcon = appMode === 'stocktake' ? '📦' : appMode === 'order' ? '📋'
      : appMode === 'receive' ? '📥' : appMode === 'replenish' ? '🔄'
      : appMode === 'price' ? '💰' : '📅'
    const modeHint = appMode === 'stocktake' ? 'Scan → set count → auto-continues'
      : appMode === 'order' ? 'Scan products you need to reorder'
      : appMode === 'receive' ? 'Scan items as they arrive from supplier'
      : appMode === 'replenish' ? 'Move stock from backroom to floor'
      : appMode === 'price' ? 'Scan to see price, margin and stock'
      : 'Scan → enter expiry date'

    if (invDone) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center"
          style={{ background: '#0d0d14', fontFamily: "'Manrope',system-ui,sans-serif" }}>
          <div className="w-20 h-20 rounded-full flex items-center justify-center mb-5"
            style={{ background: '#1D9E75' }}>
            <span className="text-white text-3xl">✓</span>
          </div>
          <h2 className="text-white text-2xl font-bold mb-2">{modeLabel} complete</h2>
          <p className="text-gray-400 text-sm mb-6">
            {invMsg || `${invItems.length} product${invItems.length !== 1 ? 's' : ''} processed`}
          </p>
          <button
            onClick={() => switchMode('sell')}
            className="px-8 py-4 rounded-2xl text-white font-bold"
            style={{ background: '#1D9E75' }}>
            Back to Sell
          </button>
        </div>
      )
    }

    if (invScanning) {
      return (
        <Suspense fallback={
          <div className="fixed inset-0 bg-black flex items-center justify-center">
            <Spinner />
          </div>
        }>
          <BarcodeScanner
            isActive
            onScan={handleInventoryScan}
            onClose={() => setInvScanning(false)}
          />
        </Suspense>
      )
    }

    return (
      <div className="min-h-screen flex flex-col"
        style={{ background: '#0d0d14', fontFamily: "'Manrope',system-ui,sans-serif" }}>

        {/* Header */}
        <div className="px-4 pt-[max(16px,env(safe-area-inset-top))] pb-3 flex-shrink-0"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.07)', background: '#13131a' }}>
          <div className="flex items-center justify-between mb-3">
            <h1 className="text-white font-semibold text-lg">
              {modeIcon} {modeLabel}
            </h1>
            <button onClick={() => switchMode('sell')}
              className="text-gray-500 text-xs px-3 py-1.5 rounded-lg"
              style={{ background: 'rgba(255,255,255,0.06)' }}>
              ✕ Cancel
            </button>
          </div>
          {/* Mode tabs */}
          <div className="grid grid-cols-4 gap-1 mb-1">
            {([
              { mode: 'sell',      label: 'Sell',      icon: '🛒' },
              { mode: 'stocktake', label: 'Count',     icon: '📦' },
              { mode: 'replenish', label: 'Replenish', icon: '🔄' },
              { mode: 'order',     label: 'Order',     icon: '📋' },
            ] as { mode: AppMode; label: string; icon: string }[]).map(({ mode, label, icon }) => (
              <button key={mode} onClick={() => switchMode(mode)}
                className="flex flex-col items-center py-2 rounded-xl text-xs font-medium"
                style={{
                  background: appMode === mode ? 'rgba(29,158,117,0.2)' : 'transparent',
                  color: appMode === mode ? '#1D9E75' : 'rgba(255,255,255,0.4)',
                  border: appMode === mode ? '1px solid rgba(29,158,117,0.3)' : '1px solid transparent',
                }}>
                <span className="text-base mb-0.5">{icon}</span>
                {label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {([
              { mode: 'receive', label: 'Receive', icon: '📥' },
              { mode: 'price',   label: 'Price',   icon: '💰' },
              { mode: 'expiry',  label: 'Expiry',  icon: '📅' },
            ] as { mode: AppMode; label: string; icon: string }[]).map(({ mode, label, icon }) => (
              <button key={mode} onClick={() => switchMode(mode)}
                className="flex flex-col items-center py-2 rounded-xl text-xs font-medium"
                style={{
                  background: appMode === mode ? 'rgba(29,158,117,0.2)' : 'transparent',
                  color: appMode === mode ? '#1D9E75' : 'rgba(255,255,255,0.4)',
                  border: appMode === mode ? '1px solid rgba(29,158,117,0.3)' : '1px solid transparent',
                }}>
                <span className="text-base mb-0.5">{icon}</span>
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Hint */}
        <div className="mx-4 mt-3 px-4 py-2.5 rounded-xl text-sm text-gray-400"
          style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
          {modeHint}
        </div>

        {/* Product card — shown after scan */}
        {invLoading && (
          <div className="mx-4 mt-3 p-4 rounded-2xl flex items-center gap-3"
            style={{ background: '#13131a', border: '1px solid rgba(255,255,255,0.07)' }}>
            <div className="w-5 h-5 rounded-full border-2 border-white/20 border-t-[#1D9E75] animate-spin" />
            <p className="text-gray-400 text-sm">Looking up…</p>
          </div>
        )}

        {!invLoading && invBarcode && (
          <div className="mx-4 mt-3 rounded-2xl overflow-hidden"
            style={{ border: '1.5px solid rgba(29,158,117,0.4)', background: '#13131a' }}>

            {/* Not found */}
            {invNotFound && !invCreating && (
              <div className="p-4">
                <p className="text-amber-400 text-xs font-bold mb-1">⚠ Not in catalogue</p>
                <p className="text-gray-500 text-xs font-mono mb-3">{invBarcode}</p>
                {invExternal?.name && (
                  <div className="p-3 rounded-xl mb-3" style={{ background: 'rgba(0,106,255,0.1)', border: '1px solid rgba(0,106,255,0.25)' }}>
                    <p className="text-xs text-gray-400 mb-1">Found online:</p>
                    <p className="text-white text-sm font-semibold">{invExternal.name}</p>
                    {invExternal.brand && <p className="text-gray-500 text-xs">{invExternal.brand}</p>}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => setInvCreating(true)}
                    className="py-3 rounded-xl text-white text-sm font-bold"
                    style={{ background: '#1D9E75' }}>+ Create</button>
                  <button onClick={() => { setInvBarcode(''); setInvNotFound(false); setInvScanning(true) }}
                    className="py-3 rounded-xl text-sm font-medium text-gray-400"
                    style={{ background: 'rgba(255,255,255,0.06)' }}>Skip</button>
                </div>
              </div>
            )}

            {/* Quick create form */}
            {invNotFound && invCreating && (
              <div className="p-4 space-y-3">
                <p className="text-white text-sm font-bold">Create product</p>
                {[
                  { label: 'Name *', val: newName, set: setNewName, mode: 'text', ph: 'Product name' },
                  { label: 'Sell price ($)', val: newPrice, set: setNewPrice, mode: 'decimal', ph: '0.00' },
                  { label: 'Cost price ($)', val: newCost, set: setNewCost, mode: 'decimal', ph: '0.00' },
                  { label: 'Shelf capacity', val: newShelf, set: setNewShelf, mode: 'numeric', ph: 'Max units on shelf' },
                ].map(f => (
                  <div key={f.label}>
                    <p className="text-gray-500 text-xs mb-1">{f.label}</p>
                    <input value={f.val} onChange={e => f.set(e.target.value)}
                      inputMode={f.mode as 'text'|'decimal'|'numeric'} placeholder={f.ph}
                      className="w-full px-3 py-2.5 rounded-xl text-white text-sm outline-none"
                      style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)' }} />
                  </div>
                ))}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button onClick={quickCreateProduct} disabled={!newName.trim() || invLoading}
                    className="py-3 rounded-xl text-white text-sm font-bold disabled:opacity-40"
                    style={{ background: '#1D9E75' }}>
                    {invLoading ? 'Creating…' : 'Create & continue'}
                  </button>
                  <button onClick={() => setInvCreating(false)}
                    className="py-3 rounded-xl text-sm text-gray-400"
                    style={{ background: 'rgba(255,255,255,0.06)' }}>Back</button>
                </div>
              </div>
            )}

            {/* Found product */}
            {invCurrent && (
              <div className="p-4">
                <p className="text-white font-bold text-base mb-1">{invCurrent.name}</p>
                <div className="flex gap-4 mb-4 text-xs text-gray-400">
                  <span>Floor: <strong className="text-white">{invCurrent.stock_quantity ?? 0}</strong></span>
                  <span>Backroom: <strong className="text-white">{invCurrent.qty_backroom ?? 0}</strong></span>
                  {invCurrent.shelf_capacity && <span>Cap: <strong className="text-white">{invCurrent.shelf_capacity}</strong></span>}
                </div>

                {/* Price mode — info only */}
                {appMode === 'price' && (
                  <div className="space-y-2 mb-4">
                    {[
                      { l: 'Sell price', v: `A$${(invCurrent.price ?? 0).toFixed(2)}`, c: 'text-white' },
                      { l: 'Cost', v: invCurrent.cost_price ? `A$${invCurrent.cost_price.toFixed(2)}` : '—', c: 'text-gray-400' },
                      { l: 'Margin', v: invCurrent.cost_price && invCurrent.price ? `${((invCurrent.price - invCurrent.cost_price) / invCurrent.price * 100).toFixed(1)}%` : '—',
                        c: invCurrent.cost_price && invCurrent.price && ((invCurrent.price - invCurrent.cost_price) / invCurrent.price) < 0.2 ? 'text-red-400' : 'text-[#1D9E75]' },
                    ].map(row => (
                      <div key={row.l} className="flex justify-between px-3 py-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.04)' }}>
                        <span className="text-gray-400 text-sm">{row.l}</span>
                        <span className={`text-sm font-bold font-mono ${row.c}`}>{row.v}</span>
                      </div>
                    ))}
                    <button onClick={() => { setInvCurrent(null); setInvBarcode(''); setInvScanning(true) }}
                      className="w-full py-3 rounded-xl text-white text-sm font-bold mt-2"
                      style={{ background: '#1D9E75' }}>Scan next →</button>
                  </div>
                )}

                {/* Replenish mode */}
                {appMode === 'replenish' && (
                  <div>
                    <p className="text-gray-400 text-xs mb-2">Units to move backroom → floor:</p>
                    <div className="flex items-center justify-center gap-4 mb-4">
                      <button onClick={() => setInvQty(q => Math.max(1, q - 1))} className="w-11 h-11 rounded-full text-white text-xl font-bold" style={{ background: 'rgba(255,255,255,0.1)' }}>−</button>
                      <span className="text-white text-2xl font-bold w-10 text-center">{invQty}</span>
                      <button onClick={() => setInvQty(q => q + 1)} className="w-11 h-11 rounded-full text-white text-xl font-bold" style={{ background: '#1D9E75' }}>+</button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={confirmInvScan} className="py-3 rounded-xl text-white text-sm font-bold" style={{ background: '#1D9E75' }}>✓ Log move</button>
                      <button onClick={() => { setInvCurrent(null); setInvBarcode(''); setInvScanning(true) }} className="py-3 rounded-xl text-sm text-gray-400" style={{ background: 'rgba(255,255,255,0.06)' }}>Skip</button>
                    </div>
                  </div>
                )}

                {/* Expiry mode */}
                {appMode === 'expiry' && (
                  <div>
                    <p className="text-gray-400 text-xs mb-2">Set expiry date:</p>
                    <input type="date" value={invExpiry} onChange={e => setInvExpiry(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl text-white text-sm outline-none mb-2"
                      style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)' }} />
                    {invExpiry && new Date(invExpiry) < new Date(Date.now() + 7 * 86400_000) && (
                      <p className="text-red-400 text-xs mb-2">⚠ Expires within 7 days — consider markdown</p>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={confirmInvScan} disabled={!invExpiry} className="py-3 rounded-xl text-white text-sm font-bold disabled:opacity-40" style={{ background: '#1D9E75' }}>✓ Save date</button>
                      <button onClick={() => { setInvCurrent(null); setInvBarcode(''); setInvScanning(true) }} className="py-3 rounded-xl text-sm text-gray-400" style={{ background: 'rgba(255,255,255,0.06)' }}>Skip</button>
                    </div>
                  </div>
                )}

                {/* Count / Order / Receive */}
                {(appMode === 'stocktake' || appMode === 'order' || appMode === 'receive') && (
                  <div>
                    <p className="text-gray-400 text-xs mb-2">
                      {appMode === 'stocktake' ? 'Qty on floor:' : appMode === 'order' ? 'Qty to order:' : 'Qty received:'}
                    </p>
                    <div className="flex items-center justify-center gap-4 mb-4">
                      <button onClick={() => setInvQty(q => Math.max(1, q - 1))} className="w-11 h-11 rounded-full text-white text-xl font-bold" style={{ background: 'rgba(255,255,255,0.1)' }}>−</button>
                      <span className="text-white text-2xl font-bold w-10 text-center">{invQty}</span>
                      <button onClick={() => setInvQty(q => q + 1)} className="w-11 h-11 rounded-full text-white text-xl font-bold" style={{ background: '#1D9E75' }}>+</button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={confirmInvScan} className="py-3 rounded-xl text-white text-sm font-bold" style={{ background: '#1D9E75' }}>
                        ✓ {appMode === 'stocktake' ? 'Set stock' : appMode === 'order' ? 'Add to order' : 'Receive'}
                      </button>
                      <button onClick={() => { setInvCurrent(null); setInvBarcode(''); setInvScanning(true) }} className="py-3 rounded-xl text-sm text-gray-400" style={{ background: 'rgba(255,255,255,0.06)' }}>Skip</button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Scanned log */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {invItems.length === 0 && !invBarcode && !invLoading ? (
            <div className="flex flex-col items-center justify-center h-40 text-center">
              <span className="text-4xl mb-3">{modeIcon}</span>
              <p className="text-gray-400 text-sm">Tap <strong className="text-white">Scan</strong> to start</p>
              <p className="text-gray-600 text-xs mt-1">Continuous · auto-resumes after each scan</p>
            </div>
          ) : (
            invItems.map((item, idx) => (
              <div key={`${item.product_id}-${idx}`}
                className="flex items-center gap-3 px-4 py-3 rounded-2xl"
                style={{ background: '#13131a', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-medium text-sm truncate">{item.product_name}</p>
                  <p className="text-gray-500 text-xs mt-0.5">{item.note ?? `qty: ${item.scanned_qty}`}</p>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button onClick={() => setInvItems(prev => prev.map(i => i.product_id === item.product_id ? { ...i, scanned_qty: Math.max(0, i.scanned_qty - 1) } : i).filter(i => i.scanned_qty > 0))}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-white font-bold"
                    style={{ background: 'rgba(255,255,255,0.1)' }}>−</button>
                  <span className="text-white font-bold w-6 text-center">{item.scanned_qty}</span>
                  <button onClick={() => setInvItems(prev => prev.map(i => i.product_id === item.product_id ? { ...i, scanned_qty: i.scanned_qty + 1 } : i))}
                    aria-label={'Increment count for ' + item.product_name}
                    className="w-11 h-11 rounded-full flex items-center justify-center text-white font-bold"
                    style={{ background: '#1D9E75' }}>+</button>
                </div>
              </div>
            ))
          )}
        </div>

        {invMsg && <p role="alert" className="text-white text-sm px-4 py-3 flex-shrink-0" style={{ background: 'rgba(239,68,68,0.18)' }}>{invMsg}</p>}
        {/* Action bar */}
        <div className="p-4 pb-safe-bottom pb-6 flex-shrink-0 grid grid-cols-2 gap-3"
          style={{ borderTop: '1px solid rgba(255,255,255,0.07)', background: '#13131a' }}>
          <button onClick={() => { setInvCurrent(null); setInvBarcode(''); setInvScanning(true) }}
            disabled={!!invBarcode && !invNotFound}
            className="py-4 rounded-2xl text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
            style={{ background: '#1D9E75' }}>
            <span>📷</span> Scan
          </button>
          <button onClick={submitInventorySession}
            disabled={invItems.length === 0 || invSubmitting || (!invSession && ['stocktake', 'order', 'receive'].includes(appMode))}
            className="py-4 rounded-2xl text-white font-semibold disabled:opacity-40"
            style={{ background: 'rgba(29,158,117,0.2)', border: '1px solid rgba(29,158,117,0.35)' }}>
            {invSubmitting ? 'Saving…' : appMode === 'price' ? `${invItems.length} checked` : `Submit (${invItems.length})`}
          </button>
        </div>
      </div>
    )
  }

  /* ══ CART VIEW (default) ═════════════════════════════════════════ */
  return (
    <div className="min-h-screen flex flex-col" style={{ background: '#0d0d14', fontFamily: "'Manrope',system-ui,sans-serif" }}>

      {/* Title bar */}
      <div className="flex items-center justify-between px-4 pt-[max(16px,env(safe-area-inset-top))] pb-3 flex-shrink-0"
        style={{ background: '#13131a' }}>
        <div>
          <h1 className="text-white font-semibold text-lg leading-tight">Aria POS</h1>
          <p className="text-xs leading-tight" style={{ color: session ? '#1D9E75' : '#ef4444' }}>
            {session ? (session.opened_by && !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(session.opened_by) ? `Register open · ${session.opened_by}` : 'Register open') : '⚠ No open register'}
          </p>
        </div>
        <a href="/pos" className="text-gray-500 text-xs px-3 py-1.5 rounded-lg"
          style={{ background: 'rgba(255,255,255,0.06)' }}>
          Desktop
        </a>
      </div>

      {/* Mode switcher */}
      <div className="px-3 py-2 flex-shrink-0"
        style={{ background: '#13131a', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
        <div className="grid grid-cols-4 gap-1 mb-1">
          {([
            { mode: 'sell',      label: 'Sell',      icon: '🛒' },
            { mode: 'stocktake', label: 'Count',     icon: '📦' },
            { mode: 'replenish', label: 'Replenish', icon: '🔄' },
            { mode: 'order',     label: 'Order',     icon: '📋' },
          ] as { mode: AppMode; label: string; icon: string }[]).map(({ mode, label, icon }) => (
            <button key={mode} onClick={() => switchMode(mode)}
              className="flex flex-col items-center py-2 rounded-xl text-xs font-medium transition-all"
              style={{
                background: appMode === mode ? 'rgba(29,158,117,0.2)' : 'transparent',
                color: appMode === mode ? '#1D9E75' : 'rgba(255,255,255,0.4)',
                border: appMode === mode ? '1px solid rgba(29,158,117,0.3)' : '1px solid transparent',
              }}>
              <span className="text-base mb-0.5">{icon}</span>
              {label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-1">
          {([
            { mode: 'receive', label: 'Receive', icon: '📥' },
            { mode: 'price',   label: 'Price',   icon: '💰' },
            { mode: 'expiry',  label: 'Expiry',  icon: '📅' },
          ] as { mode: AppMode; label: string; icon: string }[]).map(({ mode, label, icon }) => (
            <button key={mode} onClick={() => switchMode(mode)}
              className="flex flex-col items-center py-2 rounded-xl text-xs font-medium transition-all"
              style={{
                background: appMode === mode ? 'rgba(29,158,117,0.2)' : 'transparent',
                color: appMode === mode ? '#1D9E75' : 'rgba(255,255,255,0.4)',
                border: appMode === mode ? '1px solid rgba(29,158,117,0.3)' : '1px solid transparent',
              }}>
              <span className="text-base mb-0.5">{icon}</span>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Sync / offline banners */}
      {syncMsg && (
        <div className="mx-4 mt-3 px-4 py-2.5 rounded-xl text-sm font-medium text-[#1D9E75]"
          style={{ background: 'rgba(29,158,117,0.1)', border: '1px solid rgba(29,158,117,0.25)' }}>
          {syncMsg}
        </div>
      )}
      {offlineCount > 0 && !syncMsg && (
        <div className="mx-4 mt-3 px-4 py-2.5 rounded-xl text-sm font-medium text-amber-400 flex items-center justify-between"
          style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.25)' }}>
          <span>⚠ {offlineCount} sale{offlineCount > 1 ? 's' : ''} waiting to sync{whyKept(readQueue()) ? <span className="block text-xs">{whyKept(readQueue())}</span> : null}</span>
          <button onClick={() => void syncOfflineQueue()} className="text-xs underline">Sync now</button>
        </div>
      )}

      {/* Not found */}
      {notFound && (
        <div className="mx-4 mt-3 px-4 py-3 rounded-xl"
          style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)' }}>
          <p className="text-red-400 text-sm font-medium">Barcode not found: <span className="font-mono">{notFound}</span></p>
          <p className="text-red-400/60 text-xs mt-0.5">Add this product in the Products catalogue to enable scanning.</p>
          <button onClick={() => setNotFound(null)} className="text-red-400/50 text-xs mt-1">Dismiss</button>
        </div>
      )}

      {(prices.forSomebody || hasAccounts) && <MobileCustomer buyer={buyer} onPick={b => { setBuyer(b); if (payMethod === 'account') setPayMethod('eftpos'); }} businessId={businessId} kept={house.find} />}

      {/* Cart items */}
      <div className="flex-1 overflow-y-auto">
        {cart.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 p-8">
            <span className="text-5xl mb-4">🛒</span>
            <p className="text-gray-400 text-sm text-center leading-relaxed">
              Tap <strong className="text-white">Scan</strong> to add products by barcode
            </p>
          </div>
        ) : (
          <div className="p-4 space-y-2">
            {cart.map(item => (
              <div key={item.id} className="flex items-center gap-3 px-4 py-3 rounded-2xl"
                style={{ background: '#13131a', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-medium text-sm leading-tight truncate">{item.name}</p>
                  <p className="text-gray-500 text-xs mt-0.5">{fmt(item.price_cents)} each</p>
                  {item.price_why && <p className="text-gray-300 mt-0.5" style={{ fontSize: 13 }}>{item.price_why}, was {fmt(Math.round((item.price_base ?? 0) * 100))} each</p>}
                </div>
                {/* Qty controls */}
                <div className="flex items-center gap-2.5 flex-shrink-0">
                  <button onClick={() => updateQty(item.id, -1)}
                    aria-label={'Decrease quantity of ' + item.name}
                    className="w-11 h-11 rounded-full flex items-center justify-center text-white font-bold text-lg active:scale-90 transition-transform"
                    style={{ background: 'rgba(255,255,255,0.1)' }}>−</button>
                  <span className="text-white font-bold w-5 text-center">{item.quantity}</span>
                  <button onClick={() => updateQty(item.id, 1)}
                    aria-label={'Increase quantity of ' + item.name}
                    className="w-11 h-11 rounded-full flex items-center justify-center text-white font-bold text-lg active:scale-90 transition-transform"
                    style={{ background: '#1D9E75' }}>+</button>
                </div>
                {/* Line total */}
                <div className="text-right flex-shrink-0 ml-1">
                  <p className="text-white font-semibold text-sm">{fmt(item.price_cents * item.quantity)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Totals + action bar */}
      <div className="flex-shrink-0 pb-safe-bottom" style={{ borderTop: '1px solid rgba(255,255,255,0.07)', background: '#13131a' }}>
        {cart.length > 0 && (
          <div className="px-4 pt-3 pb-1 space-y-1">
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">Subtotal (inc. GST)</span>
              <span className="text-white">{fmt(subtotalCents)}</span>
            </div>
            {dayExtra.map(l => <div key={l.name} className="flex justify-between text-sm"><span className="text-gray-300">{l.name}</span><span className="text-white">{fmt(Math.round(l.amount * 100))}</span></div>)}
            <div className="flex justify-between text-xs">
              <span className="text-gray-600">GST included</span>
              <span className="text-gray-600">{fmt(gstCents)}</span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 p-4">
          {/* SCAN */}
          <button onClick={() => setView('scanning')}
            className="flex flex-col items-center justify-center py-5 rounded-2xl gap-1.5 active:scale-95 transition-transform"
            style={{ background: '#1D9E75' }}>
            <svg width="28" height="28" fill="none" viewBox="0 0 24 24" stroke="white" strokeWidth={1.5}>
              <path strokeLinecap="round" d="M6.75 4.5h.75v.75h-.75V4.5zm0 4.5h.75v.75h-.75V9zm7.5 0h.75v.75h-.75V9zm-7.5 7.5h.75v.75h-.75V16.5zm7.5 0h.75v.75h-.75V16.5zm0 3h.75v.75h-.75V19.5z"/>
              <rect x="3.75" y="3.75" width="6" height="6" rx=".75"/>
              <rect x="14.25" y="3.75" width="6" height="6" rx=".75"/>
              <rect x="3.75" y="14.25" width="6" height="6" rx=".75"/>
              <path strokeLinecap="round" d="M14.25 14.25h1.5v1.5h-1.5v-1.5zm3 0h1.5v1.5h-1.5v-1.5zm0 3h1.5v1.5h-1.5v-1.5zm-3 3h1.5v1.5h-1.5V20.25zm3-1.5h1.5"/>
            </svg>
            <span className="text-white font-semibold text-sm">Scan</span>
          </button>

          {/* CHARGE */}
          <button onClick={() => cart.length > 0 && setView('payment')}
            disabled={cart.length === 0}
            className="flex flex-col items-center justify-center py-5 rounded-2xl gap-1 disabled:opacity-35 active:scale-95 transition-transform"
            style={{ background: cart.length > 0 ? 'rgba(29,158,117,0.18)' : 'rgba(255,255,255,0.05)', border: cart.length > 0 ? '1px solid rgba(29,158,117,0.35)' : '1px solid rgba(255,255,255,0.08)' }}>
            <span className="text-white font-extrabold" style={{ fontSize: cart.length > 0 ? 22 : 16 }}>
              {cart.length > 0 ? fmt(totalCents) : 'A$0.00'}
            </span>
            <span className="text-gray-300 text-sm">Charge →</span>
          </button>
        </div>

        {cart.length > 0 && (
          <div className="px-4 pb-3 text-center">
            <button onClick={() => { setCart([]); setBuyer(null); }} className="text-xs text-red-400/50 hover:text-red-400">
              Clear cart
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
