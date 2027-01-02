// force-recompile:1779337019
'use client'
import { savedTheme } from '@/lib/ui/page-theme'
import { surchargingAllowedOn } from '@/lib/aria/compute/card-cost';
import { useEffect, useCallback, useRef, useMemo } from 'react';
import { BAKED_GLOWS } from '@/lib/anim/baked-glows.generated';
import type { OrderType } from '@/components/pos/OrderTypeSelector';
import type { CustomerDetails } from '@/components/pos/CustomerCaptureModal';
import type { ConfiguredCartItem } from '@/types/pos-modifiers';
import type { ModifierGroup as PrefetchedModifierGroup } from '@/lib/pos/modifier-engine';
import Link from 'next/link';
import { isMobileDevice, hasCameraSupport } from '@/lib/mobile-detect';
import { SFX } from '@/lib/pos-utils';
import { feedKey, takeCode, emptyWedge, type WedgeState, isSameScan, type HeardScan } from '@/lib/pos/wedge-buffer';
import { readQueue, writeQueue, settledQueue, syncableSales } from '@/lib/pos-offline';
import dynamic from 'next/dynamic';
import type { FlyToCartHandle } from '@/components/pos/FlyToCart';
import type { ReceiptTemplate, ReceiptSettings } from '@/components/pos/Receipt';
import { printReceiptWithTemplate } from '@/lib/pos-print';
import { AriaChatMessage } from '@/components/pos/AriaChatMessage';
import type { AriaResponse } from '@/components/pos/AriaChatMessage';

const CursorGlow = dynamic(() => import('@/components/pos/CursorGlow'), { ssr: false });
// AnimatedBg removed from terminal v4 — static aurora only (AuroraCanvas handles background)
const FlyToCart  = dynamic(() => import('@/components/pos/FlyToCart'),  { ssr: false });

const ModifierModal       = dynamic(() => import('@/components/pos/ModifierModal').then(m => ({ default: m.ModifierModal })), { ssr: false });
const SandwichBuilder     = dynamic(() => import('@/components/pos/SandwichBuilder').then(m => ({ default: m.SandwichBuilder })), { ssr: false });
const FloorPlan           = dynamic(() => import('@/components/pos/FloorPlan').then(m => ({ default: m.FloorPlan })), { ssr: false });
const OrderTypeSelector   = dynamic(() => import('@/components/pos/OrderTypeSelector').then(m => ({ default: m.OrderTypeSelector })), { ssr: false });
const CustomerCaptureModal = dynamic(() => import('@/components/pos/CustomerCaptureModal').then(m => ({ default: m.CustomerCaptureModal })), { ssr: false });
const Receipt             = dynamic(() => import('@/components/pos/Receipt'), { ssr: false });
const ReturnModal         = dynamic(() => import('@/components/pos/ReturnModal'), { ssr: false });
const SplitModal          = dynamic(() => import('@/components/pos/SplitModal'), { ssr: false });
const CafeSetupModal      = dynamic(() => import('@/components/pos/CafeSetupModal'), { ssr: false });
const KdsTracker          = dynamic(() => import('@/components/pos/KdsTracker'), { ssr: false });
const DiscountBar         = dynamic(() => import('@/components/pos/DiscountBar'), { ssr: false });
const ModifierPickerModal = dynamic(() => import('@/components/pos/ModifierPickerModal'), { ssr: false });
const PriceOverrideModal  = dynamic(() => import('@/components/pos/PriceOverrideModal'), { ssr: false });

// Layout system — additive
import { LayoutSwitcher } from '@/components/terminal/LayoutSwitcher';
import { LayoutWrapper } from '@/components/terminal/layouts/LayoutWrapper';
import { FastGridLayout } from '@/components/terminal/layouts/FastGridLayout';
import { ShelfLayout } from '@/components/terminal/layouts/ShelfLayout';
import { CarouselLayout } from '@/components/terminal/layouts/CarouselLayout';
import { MasonryLayout } from '@/components/terminal/layouts/MasonryLayout';
import { SearchFirstLayout } from '@/components/terminal/layouts/SearchFirstLayout';
import { EmptyLayoutState } from '@/components/terminal/layouts/EmptyLayoutState';
import type { ProductForTerminal } from '@/components/terminal/layouts/types';
import { getCurrentLayout, TerminalLayout } from '@/lib/terminal/layouts';
import { getAriaSuggestions } from '@/lib/terminal/aria-suggestions';
import { AuroraCanvas } from '@/components/terminal/AuroraCanvas';
import { AriaInlineCard } from '@/components/terminal/AriaInlineCard';
import { LiveIntelligenceBadges } from '@/components/terminal/LiveIntelligenceBadges';
import { ProductImage } from '@/components/terminal/ProductImage';
import CustomerLookupBar, { type LoyaltyCustomer, type PendingRedemption } from '@/components/pos/CustomerLookupBar';
import { heldAtTill } from '@/lib/loyalty/held';
import type { DiscountBarCartItem } from '@/components/pos/DiscountBar';
import { useScanner } from '@/lib/hardware/scanner';
import type { AppliedDiscount } from '@/lib/pos/discount-engine';
import CartLineMenu from '@/components/pos/CartLineMenu';
import { ScanGoRedeemModal } from '@/components/pos/ScanGoRedeemModal';
import { POSAriaInsight } from '@/components/pos/POSAriaInsight';
import { useToast } from '@/components/pos/Toast';
import { docketLabel, takesTabs } from '@/lib/pos/kitchen-text';
import type { SplitShare } from '@/components/pos/SplitModal';
import { DAY_SKU, addUp } from '@/lib/pos/sale-lines';
import BuyerDetails from '@/components/pos/BuyerDetails';
import GiftCardRest from '@/components/pos/GiftCardRest';
import { HouseAccountPay, onAccountCents, useHouseAccounts } from '@/components/pos/HouseAccount';
import BookingDepositPick from '@/components/pos/BookingDepositPick';
import { tenderLabel } from '@/lib/pos/tenders';
import { shouldPauseGiftCardSale, giftCardTotal, readGiftCardWarnAmount, logScamPause, SCAM_PAUSE_QUESTION, DEFAULT_GIFT_CARD_WARN_AMOUNT } from '@/lib/pos/scam-pause';
// M22 POS-STORE — the terminal's state lives in one per-terminal Zustand store (see the module header).
import { useTerminalStore } from '@/lib/pos/terminal-store/use-terminal-store';
import { terminalActions } from '@/lib/pos/terminal-store/actions';
// TILL-FIX-1
import { AvailabilityButton, hasAvailabilityButton } from '@/components/pos/Availability';
import { forgetTill } from '@/lib/pos/till-memory';
import { TillTypeAsk } from '@/components/pos/BusinessTypeAsk';
import { alcoholStop } from '@/lib/licence/alcohol';
import { askAlcoholHours } from '@/lib/licence/till-ask';
import { RefuseSale } from '@/components/licence/RefuseSale';
import { rememberKind, useFeatureChoices } from '@/lib/pos/feature-choices';
import { businessType as toBusinessType, readFeatureChoices, tillServesFood } from '@/lib/industry/business-type';
import TillOffline from '@/components/pos/TillOffline';
import { RegisterBar, TillHardwareBar } from '@/components/pos/TillBars';
import { TillStrip } from '@/components/today/StatusStrip';
import { useTillHardware } from '@/components/pos/useTillHardware';
import CloseDay, { useCloseDay } from '@/components/pos/close-day/CloseDay';
import { useCustomerPrices } from '@/components/pos/useCustomerPrices';
import { heardPolicies, sayBigDiscount } from '@/lib/pos/announce';
import { sentPrice, type PriceKind } from '@/lib/pos/customer-price';
import { createRegisterOutbox, type RegisterOutbox } from '@/lib/pos/register-outbox';
import type { LateForRegister } from '@/lib/pos/register-sync';
import UnsavedSalesBar from '@/components/pos/UnsavedSalesBar';
import { createUnsavedSales, type AfterSaleContext, type SavedSale, type UnsavedSales } from '@/lib/pos/unsaved-sales';
import { paysFor, rewardValue } from '@/lib/loyalty/point-rewards';
import { isSoldOut, isStockTracked } from '@/lib/products/availability';
// POS-2 — open tables and tabs
import { useOpenBills, type Bill, type Target } from '@/components/pos/open-bills/useOpenBills';
import OpenBillsSheet from '@/components/pos/open-bills/OpenBillsSheet';
import OpenBillsAtClose from '@/components/pos/open-bills/OpenBillsAtClose';
import SendBar, { SeatAndCourse, TabsButton } from '@/components/pos/open-bills/SendBar';
import LaybyDeposit, { useLaybyDeposit } from '@/components/pos/LaybyDeposit';
import TipPicker, { useTips } from '@/components/pos/TipPicker';
import KeepBackHint from '@/components/pos/KeepBackHint';
import { useScaleLabels } from '@/components/pos/useScaleLabels';
import { asCart, isGstFree, useDaySurcharge } from '@/components/pos/useDaySurcharge';
import { alreadyPaid, billOf, lastRound, toPay, withBillLines, type BillRef, type HoldRule } from '@/lib/pos/bill-cart';

/* ─── Types ─────────────────────────────────────────────────────── */
interface Product {
  id: string; name: string; sku: string | null; barcode: string | null;
  price: number; cost_price: number; tax_rate: number;
  tax_code_id?: string | null; additional_tax_code_ids?: string[] | null;
  stock_quantity: number; low_stock_threshold: number;
  track_stock: boolean; is_active: boolean; is_age_restricted?: boolean;
  track_inventory?: boolean | null; status?: string | null;
  category_id: string | null;
  pos_categories?: { name: string; color: string } | null;
  builder_type?: string | null;  // Sprint C — 'sandwich' | null
  image_url?: string | null;
  is_weight_based?: boolean;
  price_per_kg?: number | null;
  serial_tracked?: boolean;
  is_schedule_drug?: boolean;
  schedule_level?: string | null;
  requires_script?: boolean;
  grid_position?: number | null;
  agent_hidden?: boolean | null;
  agent_upsell_product_id?: string | null;
  agent_bundle_product_id?: string | null;
  agent_bundle_price?: number | null;
  performance_tier?: string | null;
}
interface GlobalProductHit {
  name: string; brand?: string; category?: string;
  suggested_price_cents?: number; is_age_restricted?: boolean;
}
interface Modifier { id: string; name: string; price_adjustment: number; modifier_group: string | null; }
interface VariantGroup { id: string; name: string; values: string[]; affects_price: boolean; price_map: Record<string, number>; }
interface SimpleVariant { id: string; name: string; price: number | null; sku: string | null; barcode: string | null; stock_quantity: number; sort_order: number; }
interface ModifierLink { id: string; modifier_id: string; pos_modifiers: Modifier; }
interface CartItem {
  product: Product; qty: number; discount_percent?: number;
  label?: string; variantLabel?: string; modifierDetails?: Modifier[]; unitPrice: number;
  variant_id?: string | null; variant_name?: string | null;
  /** M107 — only on a line at a customer, group or member price (lib/pos/customer-price.ts). */
  price_base?: number; price_why?: string; price_kind?: PriceKind; price_typed?: true;
  /** Special instructions, word for word. They go on the sale line and the kitchen ticket. */
  item_notes?: string;
  /** POS-2 — where it goes at the table, and which lines of an open bill it pays for. */
  seat?: number | null; course?: number | null; bill?: BillRef; bill_lines?: Array<{ id: string; qty: number }>;
}
interface Customer { id: string; name: string; email: string | null; phone: string | null; loyalty_points: number; total_spent: number; points_balance?: number; stamps_count?: number; preload_balance?: number; tags?: string[]; visit_count?: number; last_visit_at?: string | null; }
interface ParkedSale { id: string; label: string | null; items: CartItem[]; total: number; customer_id: string | null; created_at: string; }
interface RegisterSession { id: string; status: string; opening_float: number; opened_at: string; opened_by: string | null; }
interface VariantModalState { product: Product; variantGroups: VariantGroup[]; modifiers: Modifier[]; }
interface AriaChatMsg { role: 'user' | 'assistant'; content: string; structured?: AriaResponse; ts: number; }
interface RecentSale { id: string; total: number; items: number; time: Date; }

/* ─── Cash rounding ─────────────────────────────────────────────── */
function roundCash(amount: number): number { return Math.round(amount * 20) / 20; }

/* ─── Product card visual constants ─────────────────────────────── */
interface CatStyle { bg: string; text: string; emoji: string; }
const CATEGORY_STYLES: Record<string, CatStyle> = {
  'Beer & Cider':  { bg: '#FEF3C7', text: '#92400E', emoji: '🍺' },
  'Wine':          { bg: '#FDF2F8', text: '#9D174D', emoji: '🍷' },
  'Spirits':       { bg: '#EFF6FF', text: '#1E40AF', emoji: '🥃' },
  'RTD':           { bg: '#ECFDF5', text: '#065F46', emoji: '🍹' },
  'Soft Drinks':   { bg: '#F0FDF4', text: '#166534', emoji: '🥤' },
  'Water':         { bg: '#E0F2FE', text: '#0369A1', emoji: '💧' },
  'Energy Drinks': { bg: '#FFFBEB', text: '#92400E', emoji: '⚡' },
  'Sports Drinks': { bg: '#F0FDF4', text: '#166534', emoji: '🏃' },
  'Snacks':        { bg: '#FFF7ED', text: '#9A3412', emoji: '🍿' },
  'Confectionery': { bg: '#FDF4FF', text: '#7E22CE', emoji: '🍬' },
  'Coffee':        { bg: '#FEF3C7', text: '#78350F', emoji: '☕' },
  'Food':          { bg: '#FFF7ED', text: '#C2410C', emoji: '🍔' },
  'Dairy':         { bg: '#F0F9FF', text: '#0369A1', emoji: '🥛' },
  'Frozen':        { bg: '#EFF6FF', text: '#1D4ED8', emoji: '🧊' },
  'Tobacco':       { bg: '#F8FAFC', text: '#374151', emoji: '🚬' },
  'Ice Cream':     { bg: '#FDF4FF', text: '#7E22CE', emoji: '🍦' },
  'Bakery':        { bg: '#FFFBEB', text: '#92400E', emoji: '🥐' },
};
const DEFAULT_CAT_STYLE: CatStyle = { bg: '#F9FAFB', text: '#374151', emoji: '📦' };

function getCatStyle(catName: string | null | undefined): CatStyle {
  if (!catName) return DEFAULT_CAT_STYLE;
  if (CATEGORY_STYLES[catName]) return CATEGORY_STYLES[catName];
  // Map unknown categories by first char to a colour slot
  const code = catName.charCodeAt(0) % 8;
  const fallbacks: CatStyle[] = [
    { bg: '#FEF3C7', text: '#92400E', emoji: '📦' },
    { bg: '#F0FDF4', text: '#166534', emoji: '📦' },
    { bg: '#EFF6FF', text: '#1E40AF', emoji: '📦' },
    { bg: '#FDF4FF', text: '#7E22CE', emoji: '📦' },
    { bg: '#FFF7ED', text: '#9A3412', emoji: '📦' },
    { bg: '#FDF2F8', text: '#9D174D', emoji: '📦' },
    { bg: '#ECFDF5', text: '#065F46', emoji: '📦' },
    { bg: '#F9FAFB', text: '#374151', emoji: '📦' },
  ];
  return fallbacks[code] ?? DEFAULT_CAT_STYLE;
}

// Keep legacy helpers for category tabs
function getCategoryEmoji(catName: string | null | undefined): string {
  return getCatStyle(catName).emoji;
}
function getCategoryBg(catName: string | null | undefined): string {
  return getCatStyle(catName).bg;
}

const CART_SESSION_KEY = 'aria_pos_cart_v1';
type PayMethod = 'card' | 'cash' | 'split' | 'gift_card' | 'direct_deposit' | 'preload' | 'account';

/* ═══════════════════════════════════════════════════════════════════
   TERMINAL
═══════════════════════════════════════════════════════════════════ */
export default function TerminalPage() {
  // M22 POS-STORE — every `posStore.slice(...)` below is the useState it replaced: same name, type, initial.
  const posStore = useTerminalStore();
  /* ── Data ─────────────────────────────────────────────────────── */
  const [products,       setProducts]       = posStore.slice<Product[]>('products', []);
  // O(1) barcode/SKU lookup — rebuilt whenever products list changes
  const barcodeMap = useMemo(() => {
    const m = new Map<string, Product>();
    for (const p of products) {
      if (p.barcode) m.set(p.barcode, p);
      if (p.sku) m.set(p.sku, p);
    }
    return m;
  }, [products]);
  // Pre-loaded modifier cache — eliminates 4-5s API calls on every product tap
  const modifierCache = useRef<Record<string, { hasModifiers: boolean; hasVariants: boolean }>>({});
  // POS-MODIFIER-SPEED-1 — full modifier group + option data, keyed by product_id,
  // loaded alongside modifierCache above. Lets the tap handler open the sheet with
  // real data on the same tick as the tap, zero network.
  const modifierGroupsCache = useRef<Record<string, PrefetchedModifierGroup[]>>({});
  const [parkedSales,    setParkedSales]    = posStore.slice<ParkedSale[]>('parkedSales', []);
  const [loading,        setLoading]        = posStore.slice('loading', true);
  const [businessId,     setBusinessId]     = posStore.slice<string | null>('businessId', null);
  const [businessName,   setBusinessName]   = posStore.slice<string>('businessName', 'AriaPOS');
  const [lowStockItems,  setLowStockItems]  = posStore.slice<Product[]>('lowStockItems', []);
  const [lowStockDismissed, setLowStockDismissed] = posStore.slice('lowStockDismissed', false);
  const [recentSales,    setRecentSales]    = posStore.slice<RecentSale[]>('recentSales', []);
  const [showMobileBanner, setShowMobileBanner] = posStore.slice('showMobileBanner', false);
  const { showToast, ToastContainer } = useToast();

  /* ── Clock In/Out ─────────────────────────────────────────────── */
  const [showClockModal,  setShowClockModal]  = posStore.slice('showClockModal', false);
  const [clockPin,        setClockPin]        = posStore.slice('clockPin', '');
  const [clockMode,       setClockMode]       = posStore.slice<'in' | 'out'>('clockMode', 'in');
  const [clockResult,     setClockResult]     = posStore.slice<string | null>('clockResult', null);
  const [clockLoading,    setClockLoading]    = posStore.slice('clockLoading', false);

  const submitClock = async () => {
    if (!clockPin.trim() || clockLoading) return;
    setClockLoading(true);
    setClockResult(null);
    try {
      const res = await terminalActions.clock(clockMode, { pin: clockPin });
      const data = await res.json() as { ok?: boolean; message?: string; error?: string };
      setClockResult(data.message ?? data.error ?? 'Done');
      setClockPin('');
      if (data.ok) setTimeout(() => { setShowClockModal(false); setClockResult(null); }, 2000);
    } catch {
      setClockResult('Network error — try again');
    }
    setClockLoading(false);
  };

  /* ── Cart ─────────────────────────────────────────────────────── */
  const [cart,           setCart]           = posStore.slice<CartItem[]>('cart', []);
  /**
   * POS-INTEGRITY-1 §2.3 — this cart's identity, minted ONCE and reused for every attempt at
   * paying it. It is the `clientSaleRef` half of the sale's idempotency key.
   *
   * A key regenerated per attempt is not idempotency, it is a second sale with extra steps — so
   * this is a ref, not state (no re-render, no stale closure), it is minted lazily on the first
   * pay attempt, and it is cleared ONLY by clearSale() when the cart is finished with.
   */
  const saleRef = useRef<string | null>(null);
  const [scanGoOpen,     setScanGoOpen]     = posStore.slice('scanGoOpen', false);

  // Multi-business killer feature: INSTANT in-place re-skin on business switch.
  // No window.location.reload() — we clear the cart, wipe all venue-scoped
  // state, refetch this venue's products and re-skin the terminal. The API
  // is already scoped to user_active_business, so the new fetch returns ONLY
  // the switched-to venue's catalogue.
  const [switchingBusiness, setSwitchingBusiness] = posStore.slice('switchingBusiness', false);
  useEffect(() => {
    async function handleBusinessChange() {
      setSwitchingBusiness(true);
      void forgetTill(); // another shop's list must never come back as this one's
      // Clear everything that belongs to the previous venue
      setCart([]);
      setCustomer(null);
      setSelectedItem(null);
      setParkedSales([]);
      setLowStockItems([]);
      modifierCache.current = {};
      modifierGroupsCache.current = {};
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('aria_pos_products_cache');
        sessionStorage.removeItem('aria_pos_cart_v1');
      }
      try {
        // Refetch — API resolves the NEW active business server-side
        const prod = await terminalActions.loadProducts().then(r => r.json());
        if (prod.business_id)    setBusinessId(prod.business_id);
        if (prod.business_name)  setBusinessName(prod.business_name);
        setBusinessType(toBusinessType(prod.business_type, prod.business_subtype)); rememberKind(prod); pricesRef.current?.take(prod);
        if (prod.terminal_layout) setTerminalLayoutOverride(prod.terminal_layout as TerminalLayout);
        const prods: Product[] = prod.products || [];
        setProducts(prods);
        setLowStockItems(prods.filter(p => isStockTracked(p) && p.stock_quantity <= (p.low_stock_threshold ?? 5) && p.is_active));
        if (prods.length > 0) {
          const ids = prods.map(p => p.id).join(',');
          terminalActions.loadModifierGroups(ids)
            .then(r => r.ok ? r.json() : { cache: {}, modifierGroups: {} })
            .then((d: { cache?: Record<string, { hasModifiers: boolean; hasVariants: boolean }>; modifierGroups?: Record<string, PrefetchedModifierGroup[]> }) => {
              if (d.cache) modifierCache.current = d.cache;
              if (d.modifierGroups) modifierGroupsCache.current = d.modifierGroups;
            })
            .catch(() => {});
        }
      } catch {
        // Network hiccup — fall back to a hard reload so we never show stale data
        window.location.reload();
        return;
      }
      setSwitchingBusiness(false);
    }
    window.addEventListener('aria:business-changed', handleBusinessChange)
    return () => window.removeEventListener('aria:business-changed', handleBusinessChange)
  }, [])
  const [selectedItem,   setSelectedItem]   = posStore.slice<string | null>('selectedItem', null);
  const [customer,       setCustomer]       = posStore.slice<Customer | null>('customer', null);
  const [customerSearch, setCustomerSearch] = posStore.slice('customerSearch', '');
  const [customerResults, setCustomerResults] = posStore.slice<Customer[]>('customerResults', []);
  const [displaySuggestion, setDisplaySuggestion] = posStore.slice<{ id: string; offer_text: string; discount_pct: number } | null>('displaySuggestion', null);
  const [suggestionLoading, setSuggestionLoading] = posStore.slice('suggestionLoading', false);
  const [lastAddedId,    setLastAddedId]    = posStore.slice<string | null>('lastAddedId', null);
  const [agentUpsellProduct, setAgentUpsellProduct] = posStore.slice<Product | null>('agentUpsellProduct', null);
  const [discountMode,   setDiscountMode]   = posStore.slice<'pct' | 'amt' | null>('discountMode', null);
  const [discountVal,    setDiscountVal]    = posStore.slice('discountVal', '');

  /* ── Commission / sale attribution ───────────────────────────── */
  const [servedBy,       setServedBy]       = posStore.slice<string>('servedBy', '');
  const [posUserId,      setPosUserId]      = posStore.slice<string | null>('posUserId', null);

  /* ── Payment ──────────────────────────────────────────────────── */
  const [payMethod,      setPayMethod]      = posStore.slice<PayMethod>('payMethod', 'card');
  // EOD markdown — active rule if current time is past trigger
  const [eodMarkdown, setEodMarkdown] = posStore.slice<{ discount_pct: number; name: string; category_id: string|null } | null>('eodMarkdown', null);

  // Surcharge rules — loaded once on mount, applied to total based on payment method
  const [surchargeRules, setSurchargeRules] = posStore.slice<Array<{ id:string; payment_type:string|null; amount_type:string|null; amount:number; is_active:boolean; day_of_week:number[]|null }>>('surchargeRules', []);
  // Pharmacist consultation prompt (pharmacy schedule drugs)
  const [pharmPrompt,    setPharmPrompt]    = posStore.slice<{ product: Product } | null>('pharmPrompt', null);
  const [pharmConfirmed, setPharmConfirmed] = posStore.slice('pharmConfirmed', false);

  // Serial number prompt
  const [serialPrompt,   setSerialPrompt]   = posStore.slice<{ product: Product; label?: string } | null>('serialPrompt', null);
  const [serialInput,    setSerialInput]    = posStore.slice('serialInput', '');
  const [cashTendered,   setCashTendered]   = posStore.slice('cashTendered', '');
  const [splitCash,      setSplitCash]      = posStore.slice('splitCash', '');
  const [processing,     setProcessing]     = posStore.slice('processing', false);
  const [showReceipt,    setShowReceipt]    = posStore.slice<any>('showReceipt', null);
  const [giftCardCode,        setGiftCardCode]        = posStore.slice('giftCardCode', '');
  const [giftCardBalance,     setGiftCardBalance]     = posStore.slice<number | null>('giftCardBalance', null);
  const [giftCardChecking,    setGiftCardChecking]    = posStore.slice('giftCardChecking', false);
  const [giftCardError,       setGiftCardError]       = posStore.slice('giftCardError', '');
  const [directDepositRef,    setDirectDepositRef]    = posStore.slice('directDepositRef', '');
  const [directDepositName,   setDirectDepositName]   = posStore.slice('directDepositName', '');

  /* ── Register ─────────────────────────────────────────────────── */
  const [registerSession,   setRegisterSession]   = posStore.slice<RegisterSession | null>('registerSession', null);
  const [registerLoading,   setRegisterLoading]   = posStore.slice('registerLoading', true);
  const [showRegisterModal, setShowRegisterModal] = posStore.slice('showRegisterModal', false);
  const [openingFloat,      setOpeningFloat]      = posStore.slice('openingFloat', '200');
  const [openingRegister,   setOpeningRegister]   = posStore.slice('openingRegister', false);
  const [closingRegister,   setClosingRegister]   = posStore.slice('closingRegister', false);
  const [showCloseModal,    setShowCloseModal]    = posStore.slice('showCloseModal', false);
  const [closingFloat,      setClosingFloat]      = posStore.slice('closingFloat', '');
  const [registerError,     setRegisterError]     = posStore.slice<string | null>('registerError', null);

  /* ── Variants/modifiers ───────────────────────────────────────── */
  const [variantModal,     setVariantModal]     = posStore.slice<VariantModalState | null>('variantModal', null);
  const [selectedVariants, setSelectedVariants] = posStore.slice<Record<string, string>>('selectedVariants', {});
  const [selectedMods,     setSelectedMods]     = posStore.slice<Record<string, boolean>>('selectedMods', {});
  const [variantQty,       setVariantQty]       = posStore.slice('variantQty', 1);
  const [variantLoading,   setVariantLoading]   = posStore.slice('variantLoading', false);
  const [simplePriceModal, setSimplePriceModal] = posStore.slice<{ product: Product; variants: SimpleVariant[] } | null>('simplePriceModal', null);

  /* ── UI ───────────────────────────────────────────────────────── */
  const [showOutletDropdown, setShowOutletDropdown] = posStore.slice('showOutletDropdown', false);
  const [search,           setSearch]           = posStore.slice('search', '');
  const [activeCategory,   setActiveCategory]   = posStore.slice<string | null>('activeCategory', null);
  const [showParked,       setShowParked]       = posStore.slice('showParked', false);
  const [mobileTab,        setMobileTab]        = posStore.slice<'products' | 'cart' | 'aria'>('mobileTab', 'products');

  /* ── Product grid layout prefs ────────────────────────────────── */
  const [productGridOrder, setProductGridOrder] = posStore.slice<Record<string, string[]> | null>('productGridOrder', null);
  const [gridCustomising,  setGridCustomising]  = posStore.slice('gridCustomising', false);

  /* ── Aria chat ────────────────────────────────────────────────── */
  const [ariaOpen,       setAriaOpen]       = posStore.slice('ariaOpen', false);
  const [chatInput,      setChatInput]      = posStore.slice('chatInput', '');
  const [chatMessages,   setChatMessages]   = posStore.slice<AriaChatMsg[]>('chatMessages', []);
  // Weight-based pricing modal
  const [weightModal, setWeightModal] = posStore.slice<{ product: Product } | null>('weightModal', null);
  const [weightInput, setWeightInput] = posStore.slice('weightInput', '');
  const [chatLoading,    setChatLoading]    = posStore.slice('chatLoading', false);

  /* ── Missed sale ──────────────────────────────────────────────── */
  const [showMissedModal, setShowMissedModal] = posStore.slice('showMissedModal', false);
  const [missedName,      setMissedName]      = posStore.slice('missedName', '');
  const [missedQty,       setMissedQty]       = posStore.slice('missedQty', '1');
  const [missedNote,      setMissedNote]      = posStore.slice('missedNote', '');
  const [savingMissed,    setSavingMissed]    = posStore.slice('savingMissed', false);

  /* ── Age verification ──────────────────────────────────────────── */
  const [ageVerified,    setAgeVerified]    = posStore.slice('ageVerified', false);
  const [showAgeModal,   setShowAgeModal]   = posStore.slice('showAgeModal', false);

  /* ── SCAM-FIX-1 P2 — "coached by a scammer" pause (local check, no network wait) ── */
  const [showScamPause,      setShowScamPause]      = posStore.slice('showScamPause', false);
  const [giftCardWarnAmount, setGiftCardWarnAmount] = posStore.slice<number>('giftCardWarnAmount', DEFAULT_GIFT_CARD_WARN_AMOUNT);
  // TILL-FIX-1 — long-press on a product tile; the finger's last position; until when a click belongs to the press.
  const press = useRef<{ timer: ReturnType<typeof setTimeout> | null; fired: boolean; x: number; y: number; menuUntil: number }>({ timer: null, fired: false, x: 0, y: 0, menuUntil: 0 });
  // TILL-FIX-1 P3 — every sale is kept here (on the device) until the server has it. See unsaved-sales.ts.
  const businessIdRef = useRef<string | null>(null);
  businessIdRef.current = businessId;
  const afterSaveRef = useRef<(sale: SavedSale, after: AfterSaleContext) => Promise<void>>(async () => {});
  const unsavedRef = useRef<UnsavedSales | null>(null);
  if (!unsavedRef.current) unsavedRef.current = createUnsavedSales({
    send: (saleBody: string) => terminalActions.sendSale(saleBody),
    afterSave: (sale, after) => afterSaveRef.current(sale, after),
    currentBusiness: () => businessIdRef.current,
    holdBack: saleBody => registerRef.current?.holdBack(saleBody) ?? null,
  });
  // M62 — opening and closing the register with no signal: kept on this device, sent in order with its sales. See register-outbox.ts.
  const posUserIdRef = useRef<string | null>(null);
  posUserIdRef.current = posUserId;
  const registerSessionRef = useRef<RegisterSession | null>(null);
  registerSessionRef.current = registerSession;
  const loadRegisterRef = useRef<(again?: boolean) => Promise<void>>(async () => {});
  const registerRef = useRef<RegisterOutbox | null>(null);
  if (!registerRef.current) registerRef.current = createRegisterOutbox({
    open: body => terminalActions.openRegister(body), close: body => terminalActions.closeRegister(body), note: body => terminalActions.writeDown(body),
    sales: () => unsavedRef.current, currentBusiness: () => businessIdRef.current, staffId: () => posUserIdRef.current,
    changed: () => void loadRegisterRef.current(true), say: text => showToast(text, 'info'),
  });
  // M107 — prices set for a customer, a group or members. Nothing at all in a shop that has none.
  const pricesRef = useRef<ReturnType<typeof useCustomerPrices<CartItem>> | null>(null);
  const giftRestRef = useRef<'cash' | 'card' | null>(null); // how the part a gift card cannot cover is paid
  const splitRef = useRef<SplitShare[] | null>(null); // who pays what, when the bill is split between people
  const takenOffRef = useRef(new Set<string>()); // promotions staff took off this sale; they stay off until the cart is cleared
  useEffect(() => { if (cart.length === 0) takenOffRef.current.clear(); }, [cart.length]);
  const scamAckRef = useRef(0); // gift-card $ the staff member has already answered for, this cart
  const heardScan = useRef<HeardScan | null>(null); // the last code the registered scanner handled
  const scaleLabels = useScaleLabels(); // POS-2 — reads nothing until the owner turned it on
  const tips = useTips(); // POS-2 — off unless the owner turned tips on
  useEffect(() => {
    // Loaded once at mount, never on the sale path. On failure the default amount stands.
    terminalActions.loadEnterprisePolicies()
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d) { setGiftCardWarnAmount(readGiftCardWarnAmount(d.policies)); tips.take(d.policies); scaleLabels.take(d.policies); heardPolicies(d.policies); } })
      .catch(e => console.warn('[non-fatal] scam pause policy load', e));
  }, []);

  /* ── Product suggestions (/api/aria/pos-suggestions) ───────────── */
  const [suggestions,        setSuggestions]        = posStore.slice<Array<{ id: string; name: string; price: number }>>('suggestions', []);
  const [suggestionsLoading, setSuggestionsLoading] = posStore.slice('suggestionsLoading', false);

  /* ── Barcode external lookup (/api/products/barcode-lookup) ────── */
  const [barcodeLookupHit,  setBarcodeLookupHit]  = posStore.slice<GlobalProductHit | null>('barcodeLookupHit', null);
  const [barcodeScanning,   setBarcodeScanning]   = posStore.slice('barcodeScanning', false);

  /* ── ARIA-ATTACH-CUSTOMER-1 — scan a customer's loyalty code at the till ──────────────────────
     The last sale carrying a customer_id was 5 June; every loyalty engine hangs off customerId and
     none had been handed one. The cause was cost, not discoverability: the manual attach at :2732
     is four screen interactions (tap 62px field, type >=2 chars, wait for the fetch, tap a result)
     and a cashier will not pay that during a rush.
     Scanning the customer's own code is ONE physical action — the same point-and-pull already made
     for every product — and ZERO screen interactions. Stated as 1, not rounded to 0.
     Nothing new server-side: /api/pos/loyalty/scan-lookup already accepts a 10-digit short_code,
     and /[slug]/scan already renders it. This wires up a loop that was already closed at both ends. */
  const [customerScan, setCustomerScan] = posStore.slice<
    | { kind: 'looking' }
    | { kind: 'not_found'; code: string }
    | { kind: 'replace'; incoming: Customer; current: Customer }
    | null
  >('customerScan', null);
  // Read inside the wedge handler so the latest attachment is visible WITHOUT adding `customer` to
  // that effect's deps — re-subscribing a global keydown listener on every customer change is the
  // kind of churn that drops a keystroke mid-scan.
  const customerRef = useRef<Customer | null>(null);

  /* ── Quick access panel ───────────────────────────────────────── */
  const [showQuickPanel,   setShowQuickPanel]   = posStore.slice('showQuickPanel', false);

  /* ── Expiry tracking ──────────────────────────────────────────── */
  const [expiryPrompt, setExpiryPrompt] = posStore.slice<{
    product_id: string; product_name: string;
    existing_batch: { id: string; expiry_date: string; quantity_remaining: number } | null;
    mode: 'confirm_existing' | 'ask_new' | 'ask_track';
    pending_date: string;
  } | null>('expiryPrompt', null);

  /* ── Custom item / Note ───────────────────────────────────────── */
  const [showCustomItem,   setShowCustomItem]   = posStore.slice('showCustomItem', false);
  const [customItemForm,   setCustomItemForm]   = posStore.slice('customItemForm', { desc: '', price: '', qty: '1', taxable: true, isNote: false });

  /* ── Bundle choice modal (agent bundle deal) ────────────────── */
  const [bundleModal, setBundleModal] = posStore.slice<{ product: Product; bundleProduct: Product; bundlePrice: number } | null>('bundleModal', null);

  /* ── Price check mode ─────────────────────────────────────────── */
  const [priceCheckMode,   setPriceCheckMode]   = posStore.slice('priceCheckMode', false);
  const [priceCheckProd,   setPriceCheckProd]   = posStore.slice<Product | null>('priceCheckProd', null);

  /* ── Refund ───────────────────────────────────────────────────── */
  const [showRefundModal,  setShowRefundModal]  = posStore.slice('showRefundModal', false);
  const [refundSearch,     setRefundSearch]     = posStore.slice('refundSearch', '');
  const [refundResults,    setRefundResults]    = posStore.slice<any[]>('refundResults', []);
  const [refundSale,       setRefundSale]       = posStore.slice<any>('refundSale', null);
  const [refundItems,      setRefundItems]      = posStore.slice<Record<string, boolean>>('refundItems', {});
  const [processingRefund, setProcessingRefund] = posStore.slice('processingRefund', false);

  /* ── Cashier switch ───────────────────────────────────────────── */
  const [showCashierModal, setShowCashierModal] = posStore.slice('showCashierModal', false);
  const [cashierName,      setCashierName]      = posStore.slice('cashierName', '');
  const [switchingCashier, setSwitchingCashier] = posStore.slice('switchingCashier', false);

  /* ── Receipt reprint ──────────────────────────────────────────── */
  const [reprintSale,      setReprintSale]      = posStore.slice<any>('reprintSale', null);

  /* ── Default receipt template (from Canva editor) ─────────────── */
  const [receiptTemplate, setReceiptTemplate] = posStore.slice<ReceiptTemplate | null>('receiptTemplate', null);
  const [posSettings, setPosSettings] = posStore.slice<ReceiptSettings | undefined>('posSettings', undefined);

  /* ── Terminal view state ────────────────────────────────────────── */
  const [terminalView,     setTerminalView]     = posStore.slice<'pos' | 'checkout' | 'confirm'>('terminalView', 'pos');
  const [showReceiptModal, setShowReceiptModal] = posStore.slice('showReceiptModal', false);

  /* ── Context menu ─────────────────────────────────────────────── */
  const [contextMenu,      setContextMenu]      = posStore.slice<{ product: Product; x: number; y: number } | null>('contextMenu', null);

  // Layout system — additive
  const [currentLayout, setLayout] = posStore.slice<TerminalLayout>('currentLayout', 'grid');
  const [recentProductIds, setRecentProductIds] = posStore.slice<string[]>('recentProductIds', []);
  const [businessType, setBusinessType] = posStore.slice<string>('businessType', 'retail');
  // Tables, order type, kitchen and online orders were shown to cafés only; restaurants need them as much.
  // POS-1 — the type gives the default; the owner's own switches (Setup > Business Type) win.
  const posFeatures = useFeatureChoices();
  const foodVenue = tillServesFood(toBusinessType(businessType), posFeatures);
  const [terminalLayoutOverride, setTerminalLayoutOverride] = posStore.slice<TerminalLayout | null>('terminalLayoutOverride', null);
  const [showCafeSetup, setShowCafeSetup] = posStore.slice('showCafeSetup', false);
  // Cafe modifier modal (Sprint A) — additive, cafe-only
  const [modifierModalProduct,  setModifierModalProduct]  = posStore.slice<Product | null>('modifierModalProduct', null);
  // Sandwich/food builder (Sprint C) — additive, cafe-only
  const [sandwichBuilderProduct, setSandwichBuilderProduct] = posStore.slice<Product | null>('sandwichBuilderProduct', null);
  // Order context (Sprint D) — additive, cafe-only
  const [orderType,            setOrderType]            = posStore.slice<OrderType>('orderType', 'takeaway');
  const [showCustomerCapture,  setShowCustomerCapture]  = posStore.slice('showCustomerCapture', false);
  const [showFloorPlan,        setShowFloorPlan]        = posStore.slice('showFloorPlan', false);
  const [customerDetails,      setCustomerDetails]      = posStore.slice<CustomerDetails | null>('customerDetails', null);
  const [selectedTable,        setSelectedTable]        = posStore.slice<{ id: string; name: string } | null>('selectedTable', null);
  const [floorPlanEditMode,    setFloorPlanEditMode]    = posStore.slice('floorPlanEditMode', false);

  // Sprint H — cart customisation (modifier picker, price override, line menu)
  const [modifierPicker, setModifierPicker] = posStore.slice<null | { product: Product; prefetchedGroups?: PrefetchedModifierGroup[] }>('modifierPicker', null);
  const [priceOverride, setPriceOverride] = posStore.slice<null | { index: number; line: CartItem }>('priceOverride', null);
  const [editNotesState, setEditNotesState] = posStore.slice<null | { index: number; line: CartItem }>('editNotesState', null);
  const [canOverridePrice, setCanOverridePrice] = posStore.slice('canOverridePrice', false);
  useEffect(() => {
    terminalActions.loadMyPermissions()
      .then(r => r.json())
      .then(d => setCanOverridePrice(!!d.permissions?.can_override_price))
      .catch(() => {});
  }, []);

  // Outlet awareness — additive
  const [activeOutletId, setActiveOutletId] = posStore.slice<string | null>('activeOutletId', null);
  const [outlets, setOutlets] = posStore.slice<any[]>('outlets', []);
  const day = useDaySurcharge(activeOutletId);
  const prices = useCustomerPrices<CartItem>({ cart, setCart, customer, load: id => terminalActions.loadCustomerPrices(id), say: text => showToast(text, 'info'), outlet: activeOutletId });
  const house = useHouseAccounts({ on: !!posSettings?.till?.accounts, customerId: customer?.id ?? null, load: () => terminalActions.loadAccounts(), sales: unsavedRef.current }); // M103 — on account
  const houseRef = useRef(house); houseRef.current = house;
  const accountTokenRef = useRef<string | null>(null); // the manager who said yes to going over the limit
  pricesRef.current = prices;

  // Bill splitting
  const [showSplitModal,   setShowSplitModal]   = posStore.slice('showSplitModal', false);
  const [splitSaleId,      setSplitSaleId]      = posStore.slice<string | null>('splitSaleId', null);

  // KDS tracker — cafe-only
  const [showKdsTracker,   setShowKdsTracker]   = posStore.slice('showKdsTracker', false);
  const [kdsReadyOrders,   setKdsReadyOrders]   = posStore.slice<string[]>('kdsReadyOrders', []);

  // Online orders bell — Sprint J, cafe-only
  const [pendingOnlineOrders, setPendingOnlineOrders] = posStore.slice<Array<{ id: string; order_number: string; customer_name: string; total: number }>>('pendingOnlineOrders', [])
  const [showOnlineBell,      setShowOnlineBell]      = posStore.slice('showOnlineBell', false)

  // Loyalty — all business types with loyalty configured
  const [loyaltyConfig, setLoyaltyConfig] = posStore.slice<{ program_type: string; points_per_dollar: number; point_value_cents: number; stamps_to_reward: number; stamp_reward_text: string } | null>('loyaltyConfig', null);
  const [redeemActive,  setRedeemActive]  = posStore.slice('redeemActive', false);
  const [pendingRedemption, setPendingRedemption] = posStore.slice<PendingRedemption | null>('pendingRedemption', null);

  // Discounts & promotions — Sprint I, cafe-only
  const [appliedDiscounts, setAppliedDiscounts] = posStore.slice<AppliedDiscount[]>('appliedDiscounts', [])
  const [manualDiscountAmt, setManualDiscountAmt] = posStore.slice('manualDiscountAmt', 0)

  // Training mode — additive
  const [trainingMode, setTrainingMode] = posStore.slice('trainingMode', false);
  const [trainingOffTimer, setTrainingOffTimer] = posStore.slice<ReturnType<typeof setTimeout> | null>('trainingOffTimer', null);

  // Keyboard shortcuts help modal — additive
  const [showShortcutsModal, setShowShortcutsModal] = posStore.slice('showShortcutsModal', false);

  function toggleTrainingMode() {
    const newVal = !trainingMode;
    setTrainingMode(newVal);
    if (trainingOffTimer) clearTimeout(trainingOffTimer);
    if (newVal) {
      // Auto-off after 4 hours
      const t = setTimeout(() => setTrainingMode(false), 4 * 60 * 60 * 1000);
      setTrainingOffTimer(t);
    }
  }

  // Layby modal state — additive
  const [showLaybyModal, setShowLaybyModal] = posStore.slice('showLaybyModal', false);
  const [laybyDeposit, setLaybyDeposit] = posStore.slice('laybyDeposit', '');
  const [laybyDueDate, setLaybyDueDate] = posStore.slice('laybyDueDate', '');
  const [laybyNotes, setLaybyNotes] = posStore.slice('laybyNotes', '');
  const [laybyLoading, setLaybyLoading] = posStore.slice('laybyLoading', false);

  const searchRef   = useRef<HTMLInputElement>(null);
  const chatEndRef  = useRef<HTMLDivElement>(null);
  const flyRef      = useRef<FlyToCartHandle>(null);
  const cartAnchor  = useRef<HTMLDivElement>(null);
  // ARIA-ATTACH-CUSTOMER-1 — one buffer, one idle rule, both tested in wedge-buffer.test.ts.
  // Replaces three refs and a setTimeout that implemented the same idea twice with two different
  // constants (a 100ms gap check and a 150ms abandon timer).
  const wedge = useRef<WedgeState>(emptyWedge());
  const wedgeHandlerSeq = useRef(0);   // TEMPORARY — v4 handler identity
  const quickPanelRef = useRef<HTMLDivElement>(null);

  /* ── Apply saved theme on terminal mount ─────────────────────── */
  useEffect(() => {
    const stored = savedTheme('pos_theme') ?? 'dark'
    document.documentElement.setAttribute('data-theme', stored)
  }, [])

  // Paying the ordinary way after a split was started and left: the split is off.
  useEffect(() => { if (terminalView === 'checkout') splitRef.current = null; }, [terminalView]);

  /* ── POS-1 — the Tables page opens the till with ?table_id=…&table_label=…: nothing read it ── */
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), id = q.get('table_id');
    if (!id) return;
    setSelectedTable({ id, name: q.get('table_label') || 'Table' }); setOrderType('dine_in');
  }, [setSelectedTable, setOrderType]);

  /* ── sessionStorage cart persistence ─────────────────────────── */
  useEffect(() => {
    try { const saved = sessionStorage.getItem(CART_SESSION_KEY); if (saved) setCart(JSON.parse(saved)); } catch (e) { console.warn('[non-fatal]', e) }
    // Pre-fill served_by from logged-in POS user
    try {
      const posUser = localStorage.getItem('aria_pos_user');
      if (posUser) {
        const u = JSON.parse(posUser);
        if (u.name) setServedBy(u.name);
        if (u.id && u.id !== 'owner') setPosUserId(u.id);
      }
    } catch (e) { console.warn('[non-fatal]', e) }
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem(CART_SESSION_KEY, JSON.stringify(cart)); } catch (e) { console.warn('[non-fatal]', e) }
  }, [cart]);

  /* ── Keyboard shortcuts — additive ───────────────────────────── */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMeta = e.metaKey || e.ctrlKey;
      if (isMeta && e.key === '/') { e.preventDefault(); setShowShortcutsModal(s => !s); return; }
      if (isMeta && e.key === 'f') { e.preventDefault(); document.getElementById('pos-product-search')?.focus(); return; }
      if (e.key === 'Escape') { setShowShortcutsModal(false); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  /* ── Realtime price sync (multi-tab) — additive ───────────────── */
  useEffect(() => {
    if (typeof window === 'undefined') return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let channel: any = null;
    let gone = false; // POS-1: the till closed before this loaded. A second channel of the same name cannot take a listener.
    import('@/lib/supabase').then(({ supabase: sb }) => {
      if (!sb || gone) return;
      const today = new Date().toISOString().split('T')[0];
      channel = sb.channel('pos_future_prices_terminal')
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .on('postgres_changes' as any, {
          event: 'INSERT', schema: 'public', table: 'pos_future_prices',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        }, (payload: any) => {
          const effectiveFrom = payload.new?.effective_date as string | undefined;
          if (effectiveFrom && effectiveFrom <= today) {
            terminalActions.loadProducts().then(r => r.json()).then(d => {
              if (d.products) setProducts(d.products);
            }).catch(() => {});
          }
        })
        .subscribe();
    }).catch(e => console.warn('[non-fatal] live price changes are off:', (e as Error)?.message));
    return () => { gone = true; channel?.unsubscribe(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Register load ────────────────────────────────────────────── */
  const loadRegister = useCallback(async (again = false) => {
    if (!again) setRegisterLoading(true); // again: the signal is back, or a kept opening or close arrived. Nothing on screen goes away meanwhile.
    try { const r = await (again ? terminalActions.loadRegisterAgain() : terminalActions.loadRegister()); if (r.ok) { const d = await r.json(); const s = registerRef.current!.now<RegisterSession>(d.openSession ?? null); if (!again || JSON.stringify(s) !== JSON.stringify(registerSessionRef.current)) setRegisterSession(s); } }
    catch { setRegisterSession(registerRef.current!.now<RegisterSession>(registerSessionRef.current)); /* no answer: what is on screen, with what this till did since */ }
    if (!again) setRegisterLoading(false);
  }, []);
  loadRegisterRef.current = loadRegister;

  /* ── Initial data load ────────────────────────────────────────── */
  useEffect(() => {
    loadRegister();

    let onlineOrderInterval: ReturnType<typeof setInterval> | null = null;
    let kdsChannel: BroadcastChannel | null = null;

    const t0Prods = performance.now();
    Promise.all([
      terminalActions.loadProducts().then(r => r.json()),
      terminalActions.loadParked().then(r => r.json()),
      terminalActions.loadReceiptTemplates().then(r => r.json()).catch(() => ({ templates: [] })),
      terminalActions.loadSettings().then(r => r.json()).catch(() => ({ settings: null })),
    ]).then(([prod, park, tmplData, settingsData]) => {
      if (settingsData?.settings || settingsData?.seller) setPosSettings({ ...(settingsData.settings ?? {}), seller: settingsData.seller, ...(settingsData.till ? { till: settingsData.till } : {}) });
      console.log('[POS perf] products:', (performance.now() - t0Prods).toFixed(2), 'ms');
      // ALWAYS run these — no early returns until after setLoading(false)
      if (prod.business_id) setBusinessId(prod.business_id);
      if (prod.business_name) setBusinessName(prod.business_name);
      setBusinessType(toBusinessType(prod.business_type, prod.business_subtype)); rememberKind(prod); pricesRef.current?.take(prod);
      if (prod.terminal_layout) setTerminalLayoutOverride(prod.terminal_layout as TerminalLayout);

      const prods: Product[] = prod.products || [];
      setProducts(prods);
      setParkedSales(park.parked_sales || []);
      // Pre-load modifier data in bulk — eliminates per-tap API round trips
      if (prods.length > 0) {
        const ids = prods.map(p => p.id).join(',')
        terminalActions.loadModifierGroups(ids)
          .then(r => r.ok ? r.json() : { cache: {}, modifierGroups: {} })
          .then((d: { cache?: Record<string, { hasModifiers: boolean; hasVariants: boolean }>; modifierGroups?: Record<string, PrefetchedModifierGroup[]> }) => {
            if (d.cache) modifierCache.current = d.cache;
            if (d.modifierGroups) modifierGroupsCache.current = d.modifierGroups;
          })
          .catch(() => {});
      }
      setLowStockItems(prods.filter(p => isStockTracked(p) && p.stock_quantity <= (p.low_stock_threshold ?? 5) && p.is_active));

      // First-run cafe setup
      if (prod.business_type === 'cafe' && prods.length === 0) {
        setShowCafeSetup(true);
      }

      // Load loyalty config for ALL business types (not just cafe)
      terminalActions.loadLoyaltyConfig().then(r => r.json()).then(d => {
        if (d.config && d.config.program_type !== 'off') setLoyaltyConfig(d.config);
      }).catch(() => {});

      // Cafe-only side effects (NON-blocking — must not prevent setLoading)
      if (tillServesFood(toBusinessType(prod.business_type, prod.business_subtype), readFeatureChoices({ pos_features: prod.pos_features }))) {
        // KDS BroadcastChannel listener
        try {
          kdsChannel = new BroadcastChannel('aria-kds');
          kdsChannel.onmessage = (e) => {
            if (e.data?.type === 'order_ready') {
              setKdsReadyOrders(prev => [...new Set([...prev, e.data.sale_id])]);
            }
          };
        } catch { /* BroadcastChannel not available */ }
      }

      // POS-1 — any business that takes online orders, not only a food venue
      if (prod.takes_online_orders || tillServesFood(toBusinessType(prod.business_type, prod.business_subtype), readFeatureChoices({ pos_features: prod.pos_features }))) {
        // Poll for pending online orders every 30s — Sprint J
        const pollOnlineOrders = async () => {
          try {
            const res = await terminalActions.loadPendingOnlineOrders();
            if (res.ok) {
              const d = await res.json();
              const newOrders = d.orders ?? [];
              if (newOrders.length > 0) {
                setPendingOnlineOrders(newOrders);
                setShowOnlineBell(true);
                // ARIA-FIX-ASSETS-1 — was new Audio('/pos-sfx/new-order.mp3'), an asset that never
                // existed in this repo and 404'd in production. Synthesised now: no asset, no CDN,
                // works offline. The old .catch(...[non-fatal]) is what hid it for months.
                SFX.newOrder();
              } else setPendingOnlineOrders(prev => prev.length ? [] : prev); // dealt with on another screen
            }
          } catch (e) { console.error('[non-fatal]', e) }
        };
        pollOnlineOrders();
        onlineOrderInterval = setInterval(pollOnlineOrders, 30000);
      }

      // CRITICAL: runs for every business type — no early return above this line
      setLoading(false);

      // Load default receipt template (non-blocking, after terminal renders)
      const templates: ReceiptTemplate[] = tmplData.templates || [];
      if (templates.length > 0) {
        const def = templates.find((t: ReceiptTemplate) => t.is_default) ?? templates[0];
        if (def?.elements?.length) setReceiptTemplate(def);
      }
    }).catch(() => setLoading(false));

    // Cleanup — correct location: useEffect return, not .then() callback
    return () => {
      if (onlineOrderInterval) clearInterval(onlineOrderInterval);
      if (kdsChannel) { try { kdsChannel.close(); } catch (e) { console.warn('[non-fatal]', e) } }
    };
  }, [loadRegister]);

  /* ── Layout init from business_type + localStorage — additive ── */
  useEffect(() => {
    setLayout(getCurrentLayout(businessType, terminalLayoutOverride));
  }, [businessType, terminalLayoutOverride]);

  /* ── businessId-gated fetches — merged to avoid waterfall ──────── */
  useEffect(() => {
    if (!businessId) return;
    function checkEod() {
      terminalActions.loadEodMarkdown()
        .then(r => r.json())
        .then((d: { rules?: Array<{ trigger_time:string; discount_pct:number; name:string; is_active:boolean; days_of_week:number[]|null; category_id:string|null }> }) => {
          const now = new Date();
          const todayDow = now.getDay();
          const nowMins = now.getHours() * 60 + now.getMinutes();
          const active = (d.rules ?? []).find(r => {
            if (!r.is_active) return false;
            const [h, m] = r.trigger_time.split(':').map(Number);
            const ruleMins = h * 60 + m;
            const dayOk = !r.days_of_week || r.days_of_week.includes(todayDow);
            return dayOk && nowMins >= ruleMins;
          });
          setEodMarkdown(active ? { discount_pct: active.discount_pct, name: active.name, category_id: active.category_id } : null);
        })
        .catch(() => null);
    }
    const surchargeFetch = terminalActions.loadSurchargeRules()
      .then(r => r.json())
      .then((d: { rules?: Array<{ id:string; payment_type:string|null; amount_type:string|null; amount:number; is_active:boolean; day_of_week:number[]|null }> }) => {
        day.take(d);
        // M14 phase 5 — from 1 October the card networks are expected to forbid surcharging under
        // their scheme rules, so no rule is applied from that instant. Filtering here stops the
        // CHARGE, not merely the line on screen; the surcharge row below renders only when
        // surchargeAmt > 0, so both stop together. The owner's saved rules are untouched.
        setSurchargeRules(surchargingAllowedOn() ? (d.rules ?? []).filter(r => r.is_active) : []);
      })
      .catch(() => null);
    const outletsFetch = import('@/lib/supabase').then(({ supabase: sb }) => {
      if (!sb) return;
      sb.from('pos_outlets')
        .select('id, name, is_global, is_default, code')
        .eq('business_id', businessId)
        .eq('active', true)
        .order('is_global', { ascending: false })
        .order('name')
        .then(({ data, error }: { data: any[] | null; error: unknown }) => {
          const list = data ?? [];
          // No answer (opened without internet): stay on the outlet this till was last on.
          const last = error ? localStorage.getItem('aria-active-outlet') ?? localStorage.getItem('pos_outlet_id') : null;
          if (last) setActiveOutletId(last);
          setOutlets(list);
          if (list.length > 0) {
            const stored = typeof window !== 'undefined' ? localStorage.getItem('aria-active-outlet') : null;
            const found = stored ? list.find((o: any) => o.id === stored) : null;
            const chosen = found ?? list[0];
            setActiveOutletId(chosen.id);
            // Keep legacy key in sync for sale API
            if (typeof window !== 'undefined') localStorage.setItem('pos_outlet_id', chosen.id);
          }
        });
    });
    Promise.all([surchargeFetch, outletsFetch]).catch(() => null);
    checkEod();
    const timer = setInterval(checkEod, 60_000);
    return () => clearInterval(timer);
  // Only re-run when businessId resolves — intentionally exclude activeOutletId
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  // Sync offline queue when connection restored.
  //
  // POS-OFFLINE-1a — TWO THINGS WERE WRONG HERE, AND ONE OF THEM MEANT THIS NEVER RAN AT ALL.
  //
  // 1. WRONG KEY. This read `aria_offline_queue`; the queue module writes `aria_pos_offline_queue`
  //    (src/lib/pos-offline.ts:7). Nothing in the repo has EVER written `aria_offline_queue` —
  //    it is read here and removed here, and that is its entire lifecycle. So this effect has
  //    always seen an empty array and returned immediately. The main till has no offline
  //    queueing of its own; only /pos/mobile queues sales. Giving the terminal real offline
  //    capability is POS-OFFLINE-1, deliberately not attempted here.
  //
  // 2. CLEAR-ALL ON PARTIAL SUCCESS. `if (d.synced > 0) localStorage.removeItem(...)` destroyed
  //    every unsynced sale in the batch the moment one succeeded. Inert today because of (1),
  //    but a dormant data-loss bug is still a data-loss bug — it was waiting for someone to fix
  //    the key. It is removed rather than left as a trap.
  //
  // The route now returns { synced: string[], failed: [...] } and 207 on partial failure, so the
  // old `d.synced > 0` numeric test would silently be false forever. This reads the canonical
  // queue and removes ONLY server-confirmed refs.
  useEffect(() => {
    function handleOnline() {
      const queue = readQueue()
      const sendable = syncableSales(queue)
      if (sendable.length === 0) return
      terminalActions.syncOfflineSales({ sales: sendable, business_id: businessId }).then(r => {
        if (!r.ok && r.status !== 207) return null
        return r.json()
      }).then((d: { synced?: string[]; failed?: Array<{ ref: string; reason: string }> } | null) => {
        if (!d) return
        writeQueue(settledQueue(queue, d.synced ?? [], d.failed ?? []))
      }).catch(() => {})
    }
    window.addEventListener('online', handleOnline)
    handleOnline() // also try on mount
    return () => window.removeEventListener('online', handleOnline)
  }, [businessId])

  /* ── Mobile detection ────────────────────────────────────────── */
  useEffect(() => {
    if (isMobileDevice() && hasCameraSupport()) setShowMobileBanner(true);
  }, []);

  /* ── Keyboard shortcuts ───────────────────────────────────────── */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); if (window.innerWidth >= 768) setAriaOpen(prev => !prev); else setMobileTab('aria'); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  /* ── ARIA-DISPLAY-2C — keep display_mode fresh ────────────────────
     THE BUG THIS FIXES: /api/pos/settings is read exactly once, in the mount-only effect above
     (:592). The owner flips the display mode in a DIFFERENT window, so this terminal never learns
     and keeps stamping its stale cached value into every payload — and the display faithfully
     renders what it is told. The window that needed to learn about the change was the TERMINAL,
     not the display.

     Event-driven only: a channel message, or the tab regaining focus. Nothing here runs per item,
     nothing is awaited on the add-item path, and a failure leaves the till exactly as it is. */
  useEffect(() => {
    let cancelled = false;

    const reread = () => {
      terminalActions.loadSettings()
        .then(r => r.json())
        .then(d => { if (!cancelled && (d?.settings || d?.seller)) setPosSettings({ ...(d.settings ?? {}), seller: d.seller, ...(d.till ? { till: d.till } : {}) }); })
        .catch(() => { /* non-fatal: the till must not care that a backdrop setting is stale */ });
    };

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('aria-pos-display');
        bc.onmessage = (ev: MessageEvent) => {
          const d = ev.data as { type?: string; mode?: string } | null;
          if (d?.type !== 'display_mode') return;
          // Apply the mode we were handed immediately so the next payload is already correct, and
          // re-read behind it so the rest of the settings object stays consistent.
          if (d.mode === 'classic' || d.mode === 'journey') {
            const mode = d.mode;
            setPosSettings(prev => ({ ...(prev ?? {}), display_mode: mode } as typeof prev));
          }
          reread();
        };
      } catch { /* BroadcastChannel unavailable — focus path below still covers it */ }
    }

    // Safety net for the case the channel cannot cover: this terminal was closed, backgrounded or
    // asleep when the owner flipped the setting, so the message was never delivered.
    const onVisible = () => { if (document.visibilityState === 'visible') reread(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);

    return () => {
      cancelled = true;
      if (bc) bc.close();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  /* ── Customer display sync ────────────────────────────────────── */
  useEffect(() => {
    const timer = setTimeout(() => {
      if (showReceipt) return;
      try {
        const sub = cart.reduce((s, i) => s + i.unitPrice * i.qty * (1 - (i.discount_percent ?? 0) / 100), 0);
        const tax = sub - sub / 1.1;
        const tot = sub;
        const payload = JSON.stringify({
          status: cart.length > 0 ? 'active' : 'idle',
          business_name: businessName,
          items: cart.map(i => ({
            id:        i.product.id,
            name:      i.label ?? i.product.name,
            cat:       i.product.pos_categories?.name?.toLowerCase() ?? 'other',
            category:  i.product.pos_categories?.name ?? 'other',
            price:     i.unitPrice,
            price_cents: Math.round(i.unitPrice * 100),
            quantity:  i.qty,
          })),
          subtotal_cents: Math.round(sub * 100),
          discount_cents: 0,
          tax_cents: Math.round(tax * 100),
          total_cents: Math.round(tot * 100),
          customer_name: customer?.name ?? null,
          customer_id: customer?.id ?? null, // STEAL-1 P4 — the display window looks up the rest itself
          loyalty_points: customer?.loyalty_points ?? 0,
          // ARIA-DISPLAY-2B — the display's backdrop choice rides the payload that already exists,
          // so the setting reaches the screen down the path that is already proven rather than a
          // second one. pos_settings currently has ZERO rows for every business, so `undefined` is
          // the NORMAL case today, not an edge case — 'classic' is the real default.
          display_mode: (posSettings as { display_mode?: string } | undefined)?.display_mode ?? 'classic',
          timestamp: Date.now(),
        });
        localStorage.setItem('aria_display_state', payload);
        localStorage.setItem('aria_pos_display_state', payload); // legacy
      } catch (e) { console.warn('[non-fatal]', e) }
    }, 50);
    return () => clearTimeout(timer);
    // posSettings added so a mode change propagates on the next write without a terminal reload.
  }, [cart, customer, businessName, showReceipt, posSettings]);

  /* ── ARIA-ATTACH-CUSTOMER-1 — scan resolution ─────────────────────────────────────────────────
     Keep the customer ref current for the wedge handler below. */
  useEffect(() => { customerRef.current = customer; }, [customer]);
  // TILL-FIX-1 P2 — a reward belongs to the customer it was picked for, however the customer is changed.
  useEffect(() => {
    setPendingRedemption(null);
    setAppliedDiscounts(prev => prev.some(d => d.promotion_id.startsWith('loyalty-redeem-')) ? prev.filter(d => !d.promotion_id.startsWith('loyalty-redeem-')) : prev);
  }, [customer?.id, setPendingRedemption, setAppliedDiscounts]);

  /** Step 3 of the disambiguation, extracted so the customer branch can fall through to it.
   *  `wasCustomerShaped` decides which "not found" affordance the cashier sees when BOTH miss. */
  const globalProductLookup = useCallback((code: string, wasCustomerShaped: boolean) => {
    setBarcodeLookupHit(null);
    setBarcodeScanning(true);
    terminalActions.lookupBarcode(code)
      .then(r => r.json())
      .then(d => {
        if (d.found && d.product) { setBarcodeLookupHit(d.product as GlobalProductHit); return; }
        // Neither a customer nor a product. For a 10-digit code the honest message is about the
        // loyalty code — "Not in your catalogue — add via Products" is actively misleading, and
        // it is the failure a cashier hits most during setup.
        if (wasCustomerShaped) setCustomerScan({ kind: 'not_found', code });
      })
      .catch(() => { if (wasCustomerShaped) setCustomerScan({ kind: 'not_found', code }); })
      .finally(() => setBarcodeScanning(false));
  }, []);

  /** Step 2: a 10-digit code that is not a catalogued product. Resolve it as a customer. */
  const resolveCustomerScan = useCallback(async (code: string) => {
    console.log('[SCAN-DIAG v3] resolveCustomerScan ENTERED', code);   // TEMPORARY
    setBarcodeLookupHit(null);
    setCustomerScan({ kind: 'looking' });
    let data: Record<string, unknown> | null = null;
    try {
      console.log('[SCAN-DIAG v3] about to fetch scan-lookup');       // TEMPORARY
      const r = await terminalActions.lookupLoyaltyCode({ code });
      data = await r.json() as Record<string, unknown>;
      console.log('[SCAN-DIAG v3] scan-lookup replied', JSON.stringify(data));   // TEMPORARY
    } catch (e) { console.log('[SCAN-DIAG v3] scan-lookup THREW', (e as Error).message); }

    if (!data || data.found !== true) {
      setCustomerScan(null);
      globalProductLookup(code, true);   // a 10-digit PRODUCT barcode must still work
      return;
    }

    // email/phone deliberately null: scan-lookup does not return them and the till does not need
    // them to attach. Less PII in terminal state, and none of it can reach the customer display.
    const incoming: Customer = {
      id: String(data.customer_id), name: String(data.name ?? 'Customer'),
      email: null, phone: null,
      loyalty_points: Number(data.points_balance ?? 0),
      total_spent: Number(data.total_spent ?? 0),
      points_balance: Number(data.points_balance ?? 0),
      stamps_count: Number(data.stamps_count ?? 0),
      preload_balance: Number(data.preload_balance ?? 0),
      visit_count: Number(data.visit_count ?? 0),
    };

    const current = customerRef.current;
    if (current && current.id !== incoming.id) {
      // PROMPT, never silent replace. Two customers at a counter and the second holds up a phone is
      // not a rare case, and points landing on a stranger's account is invisible to both of them.
      // Ignoring instead would leave a mis-scan uncorrectable except via the four-tap flow this
      // sprint exists to avoid. The extra tap is paid ONLY in the collision case.
      setCustomerScan({ kind: 'replace', incoming, current });
      return;
    }
    setCustomerScan(null);
    if (current && current.id === incoming.id) { SFX.scan(); return; }  // same customer — no-op
    setCustomer(incoming);
    SFX.scan();
  }, [globalProductLookup]);

  /* ── Barcode scanner ──────────────────────────────────────────── */
  useEffect(() => {
    // TEMPORARY DIAGNOSTIC v4 — identify EVERY handler instance and every keystroke it receives,
    // so "which handler saw which key, in what order" stops being a matter of inference.
    const hid = ++wedgeHandlerSeq.current;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key && e.key.length === 1) {
        console.log('[SCAN-DIAG v4] h#' + hid + ' KEY ' + JSON.stringify({
          key: e.key,
          target: target ? (target.tagName ?? String(target)) : String(target),
          isSearchRef: target === searchRef.current,
          willFilter: target === searchRef.current || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA',
        })); // TEMPORARY
      }
      if (target === searchRef.current) return;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      const now = Date.now();
      if (e.key === 'Enter') {
        // ARIA-ATTACH-CUSTOMER-1 — buffer rules live in lib/pos/wedge-buffer.ts so they are tested
        // rather than argued about. takeCode applies the SAME idle rule as feedKey, which is what
        // the removed 150ms setTimeout used to do with a different constant.
        const { code: taken, next } = takeCode(wedge.current, now);
        wedge.current = next;
        const code = taken ?? '';
        if (isSameScan(heardScan.current, code, Date.now())) return; // the registered scanner already rang it up
        if (code.length >= 4) {
          const t0Bc = performance.now();
          const hit = barcodeMap.get(code);
          console.log('[POS perf] barcode:', (performance.now() - t0Bc).toFixed(2), 'ms');
          // TEMPORARY DIAGNOSTIC — ARIA-ATTACH-CUSTOMER-1. Remove once the scan path is confirmed.
          // Two rounds of inference disagreed with observation; this ends it with facts.
          console.log('[SCAN-DIAG v3]', JSON.stringify({
            code,
            codeLen: code.length,
            hit: hit ? { id: hit.id, name: hit.name, is_active: hit.is_active } : null,
            tenDigit: /^\d{10}$/.test(code),
            branch: (hit && hit.is_active) ? 'product'
                  : (!hit && /^\d{10}$/.test(code)) ? 'customer'
                  : (!hit) ? 'global_product'
                  : 'inactive_product_noop',
          }));
          // ARIA-ATTACH-CUSTOMER-1 — three-step disambiguation, in this order deliberately:
          //   1. a catalogued product WINS OUTRIGHT. Product scanning is untouched on its hot path,
          //      so a 10-digit SKU that is in the catalogue still rings up as a product.
          //   2. a miss that is exactly 10 digits -> resolve as a loyalty short_code. Retail
          //      barcodes are EAN-13/UPC-A/EAN-8/ITF-14 (13/12/8/14), so 10 digits does not collide
          //      with a standard symbology; the only overlap is a custom 10-digit SKU, which step 1
          //      already claims.
          //   3. anything else -> the existing global product lookup, unchanged.
          if (hit && hit.is_active) {
            SFX.scan();
            checkAndAddToCart(hit);
          } else if (!hit && ringLabel(code)) {
            // POS-2 — a scale label: rung up at the price or weight printed on it
          } else if (!hit && /^\d{10}$/.test(code)) {
            void resolveCustomerScan(code);
          } else if (!hit) {
            globalProductLookup(code, false);
          }
        }
        return;
      }
      if (e.key === 'F1')  { e.preventDefault(); searchRef.current?.focus(); return; }
      if (e.key === 'F2')  { e.preventDefault(); setShowCustomItem(true); return; }
      if (e.key === 'F3')  { e.preventDefault(); parkSale(); return; }
      if (e.key === 'F8')  { e.preventDefault(); setPayMethod('cash'); return; }
      if (e.key === 'F9')  { e.preventDefault(); setPayMethod('card'); return; }
      if (e.key === 'F10') { e.preventDefault(); if (cart.length > 0 && registerIsOpen) setTerminalView('checkout'); return; }
      if (e.key === 'Escape') { if (!variantModal) confirmClear(); return; }
      if (e.key.length === 1) {
        // feedKey resets on an idle gap and THEN appends, so the character whose own arrival
        // triggered the reset is kept. The first keystroke of every scan arrives after an idle gap
        // by definition — losing it would make a 10-digit customer code nine digits and it would
        // never reach the customer branch.
        const before = wedge.current;                                   // TEMPORARY
        wedge.current = feedKey(wedge.current, e.key, now);
        console.log('[SCAN-DIAG v4] h#' + hid + ' FEED ' + JSON.stringify({
          key: e.key, before: before.buffer, after: wedge.current.buffer,
          gap: now - before.lastKeyAt,
        })); // TEMPORARY
      }
    };
    console.log('[SCAN-DIAG v4] ATTACH handler#' + hid); // TEMPORARY
    window.addEventListener('keydown', onKey);
    return () => {
      console.log('[SCAN-DIAG v4] DETACH handler#' + hid); // TEMPORARY — proves cleanup ran
      window.removeEventListener('keydown', onKey);
    };
  }, [products, variantModal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hardware scanner hook — enabled when a dedicated USB/HID scanner is registered
  const [hasDedicatedScanner, setHasDedicatedScanner] = posStore.slice('hasDedicatedScanner', false);
  useEffect(() => {
    terminalActions.loadHardwareDevices()
      .then(r => r.json())
      .then(d => {
        const scanners = (d.devices ?? []).filter((dev: { device_type: string; is_active: boolean }) => dev.device_type === 'barcode_scanner' && dev.is_active);
        setHasDedicatedScanner(scanners.length > 0);
      })
      .catch(() => null);
  }, []);
  // ARIA-ATTACH-CUSTOMER-1 — the HARDWARE path needs the same three steps as the wedge path.
  //
  // This callback was product-only, and it attaches with {capture:true} the moment a dedicated
  // scanner is registered — i.e. exactly when the handheld this feature needs is plugged in. Left
  // as it was, buying the scanner would have silently switched customer scanning off again.
  useScanner(
    (code) => {
      heardScan.current = { code, at: Date.now() };
      const hit = barcodeMap.get(code);
      console.log('[SCAN-DIAG v3] HARDWARE path fired', JSON.stringify({ code, hasHit: !!hit })); // TEMPORARY
      if (hit && hit.is_active) { SFX.scan(); checkAndAddToCart(hit); return; }
      if (!hit && ringLabel(code)) return;
      if (!hit && /^\d{10}$/.test(code)) { void resolveCustomerScan(code); return; }
      if (!hit) globalProductLookup(code, false);
    },
    { minLength: 4, maxGapMs: 50 },
    hasDedicatedScanner,
  );

  /* ── Customer search ──────────────────────────────────────────── */
  const searchCustomers = useCallback(async (q: string) => {
    if (q.length < 2) { setCustomerResults([]); return; }
    // No signal: the customers with an account are kept on the till, so they can still be found.
    const r = await terminalActions.searchCustomers(q, businessId).catch(e => { const kept = houseRef.current.find(q); if (!kept.length) throw e; setCustomerResults(kept.map(k => ({ id: k.id, name: k.name, email: null, phone: k.phone, loyalty_points: 0, total_spent: 0 }))); return null; });
    if (!r) return;
    const d = await r.json();
    setCustomerResults(d.customers || []);
  }, []);
  useEffect(() => { searchCustomers(customerSearch); }, [customerSearch, searchCustomers]);

  /* ── Aria chat scroll ─────────────────────────────────────────── */
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chatMessages]);

  /* ── Close context menu on outside click ──────────────────────── */
  useEffect(() => {
    if (!contextMenu) return;
    // Lifting the finger that opened the menu also makes a click: that one must not close it.
    const close = () => { if (Date.now() < press.current.menuUntil) return; setContextMenu(null); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [contextMenu]);

  /* ── Product suggestions — debounced on cart change ───────────── */
  useEffect(() => {
    if (cart.length === 0) { setSuggestions([]); return; }
    const timer = setTimeout(async () => {
      setSuggestionsLoading(true);
      try {
        const res = await terminalActions.suggestProducts({ cart_item_ids: cart.map(i => i.product.id) });
        if (res.ok) {
          const d = await res.json();
          setSuggestions((d.suggestions ?? []).slice(0, 3));
        }
      } catch { /* non-critical */ }
      setSuggestionsLoading(false);
    }, 800);
    return () => clearTimeout(timer);
  }, [cart.map(i => i.product.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ─── Layout preferences — load on mount ─────────────────────── */
  useEffect(() => {
    terminalActions.loadLayoutPreferences().then(r => r.ok ? r.json() : null).then(d => {
      if (d?.product_grid_order) setProductGridOrder(d.product_grid_order)
    }).catch(() => {})
  }, []);

  /* ─── Product grid order prefs (loaded by POSSidebar, broadcast via event) ── */
  useEffect(() => {
    const cached = (window as Window & { __posProductGridOrder?: Record<string, string[]> | null }).__posProductGridOrder
    if (cached !== undefined) setProductGridOrder(cached)
    const handler = (e: Event) => setProductGridOrder((e as CustomEvent<Record<string, string[]> | null>).detail)
    window.addEventListener('pos-product-grid-order', handler)
    return () => window.removeEventListener('pos-product-grid-order', handler)
  }, []);

  useEffect(() => {
    const handler = () => setGridCustomising(v => !v)
    window.addEventListener('pos-customise-layout', handler)
    return () => window.removeEventListener('pos-customise-layout', handler)
  }, []);

  /* ─── Derived values ─────────────────────────────────────────── */
  const categories = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of products) {
      if (p.pos_categories?.name) m.set(p.pos_categories.name, p.pos_categories.color);
    }
    return Array.from(m.entries()).map(([name, color]) => ({ name, color }));
  }, [products]);

  const displayedProducts = useMemo(() => {
    let ps = products.filter(p => p.is_active && !p.agent_hidden);
    if (activeCategory) ps = ps.filter(p => p.pos_categories?.name === activeCategory);
    if (search.trim()) {
      const q = search.toLowerCase();
      ps = ps.filter(p =>
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q) ||
        (p.barcode ?? '').toLowerCase().includes(q)
      );
    }
    return ps;
  }, [products, activeCategory, search]);

  const ageRestrictedInCart = useMemo(() =>
    cart.some(i => (i.product as any).is_age_restricted), [cart]);

  // Local Aria suggestions for SearchFirstLayout — additive
  const ariaSuggestedIds = useMemo(() => {
    const lps: ProductForTerminal[] = displayedProducts.map(p => ({
      id: p.id, name: p.name, sku: p.sku ?? '',
      category: p.pos_categories?.name ?? null,
      price: p.price, stock_quantity: p.stock_quantity,
      track_inventory: isStockTracked(p), active: p.is_active, sold_out: isSoldOut(p),
    }));
    return getAriaSuggestions({
      products: lps,
      recentProductIds,
      cartProductIds: cart.map(i => i.product.id),
      nowAEST: new Date(),
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayedProducts, recentProductIds, cart.map(i => i.product.id).join(',')]);

  const activeCategoryId = useMemo(
    () => activeCategory ? (displayedProducts[0]?.category_id ?? null) : null,
    [activeCategory, displayedProducts]
  );

  const orderedProducts = useMemo(() => {
    const savedOrder = activeCategoryId ? productGridOrder?.[activeCategoryId] : undefined;
    if (!savedOrder) return displayedProducts;
    const map = new Map(displayedProducts.map(p => [p.id, p]));
    const sorted = savedOrder.map(id => map.get(id)).filter((p): p is typeof displayedProducts[0] => p !== undefined);
    const unsaved = displayedProducts.filter(p => !savedOrder.includes(p.id));
    return [...sorted, ...unsaved];
  }, [displayedProducts, activeCategoryId, productGridOrder]);

  const layoutProducts = useMemo<ProductForTerminal[]>(() => orderedProducts.map(p => ({
    id: p.id,
    name: p.name,
    sku: p.sku ?? '',
    barcode: p.barcode,
    category: p.pos_categories?.name ?? null,
    price: p.price,
    cost_price: p.cost_price,
    stock_quantity: p.stock_quantity,
    image_url: (p as any).image_url ?? null,
    image_source: (p as any).image_source ?? null,
    container_type: null,
    description: (p as any).description ?? null,
    track_inventory: isStockTracked(p),
    active: p.is_active,
    sold_out: isSoldOut(p),
    agent_bundle_product_id: p.agent_bundle_product_id ?? null,
    agent_bundle_price: p.agent_bundle_price ?? null,
    performance_tier: p.performance_tier ?? null,
  })), [orderedProducts]);

  const cartForAria = useMemo(
    () => cart.map(c => ({ product_id: c.product.id, name: c.label ?? c.product.name, category: c.product.pos_categories?.name ?? null })),
    [cart]
  );

  const cartForDiscount = useMemo(
    () => cart.map((i): DiscountBarCartItem => ({
      product_id: i.product.id,
      product_name: i.product.name,
      category_id: i.product.category_id,
      qty: i.qty,
      unit_price: i.unitPrice,
      ...(prices.alone(i) ? { alone: true } : {}),
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cart]
  );

  const loyaltyCustomer = customer && (customer.points_balance ?? customer.loyalty_points ?? 0) > 0;

  /* ─── Cart calculations ──────────────────────────────────────── */
  const cartKey    = (i: CartItem) => `${i.product.id}::${i.label ?? i.product.name}` + (i.item_notes ? '::' + i.item_notes : '') + (i.bill_lines ? '::' + i.bill_lines[0]?.id : i.seat || i.course ? `::${i.seat ?? ''}/${i.course ?? ''}` : '');
  const subtotal   = cart.reduce((s, i) => s + i.unitPrice * i.qty * (1 - (i.discount_percent ?? 0) / 100), 0);
  // BUGFIX-POS-4 FIX 1 — the sale-level promo discount (the "% Disc" quick discount + applied promotions) was
  // displayed but NEVER subtracted from the charged total (customers overcharged). Fold it in HERE, before the
  // surcharge, so: (a) the customer is charged the discounted amount, and (b) AU card surcharge is correctly a
  // percentage of the amount ACTUALLY charged (the discounted subtotal), not the pre-discount subtotal.
  // TILL-FIX-1 P2 — a reward bought with points takes one of ITS item off this bill. Worked out from the
  // cart as it is now, so taking the item out of the cart takes the reward off too (and no points are used).
  const rewardOff = paysFor(pendingRedemption?.items)
    ? rewardValue(pendingRedemption?.items ?? null, cart.map(i => ({ product_id: i.product.id, category_id: i.product.category_id, unit_price: i.unitPrice, quantity: i.qty, discount_percent: i.discount_percent })))
    : 0;
  const allDiscounts: AppliedDiscount[] = pendingRedemption && rewardOff > 0
    ? [...appliedDiscounts, { promotion_id: 'loyalty-redeem-' + (pendingRedemption.rule_id ?? 'stamp'), promotion_name: pendingRedemption.reward_redeemed ?? 'Loyalty reward', type: 'amount_off', amount_off: rewardOff, description: pendingRedemption.reward_redeemed ?? 'Loyalty reward', requires_code: false, stacks_with_others: true, stack_priority: 0 } as AppliedDiscount]
    : appliedDiscounts;
  const rewardPaysAll = rewardOff > 0 && subtotal > 0;
  const promoDiscount = Math.min(subtotal, Math.max(0, manualDiscountAmt + allDiscounts.reduce((s, d) => s + (d.amount_off ?? 0), 0)));
  const discountedSubtotal = Math.max(0, subtotal - promoDiscount);
  // Sprint E: engine computes authoritative tax on finalize. Display uses flat 1.1 estimate.
  // POS-2 — weekend or public-holiday surcharge: off unless the owner turned the day on. Its own line on the bill.
  const dayExtra = day.linesFor(cart.map(i => ({ total: i.unitPrice * i.qty * (1 - (i.discount_percent ?? 0) / 100), gstFree: isGstFree(i.product as Product & { gst_exempt?: boolean | null }) })), promoDiscount);
  const dayCart = asCart<CartItem>(dayExtra), dayAmt = addUp(dayExtra, l => l.amount);
  const taxAmount  = discountedSubtotal - discountedSubtotal / 1.1 + addUp(dayExtra, l => l.gstFree ? 0 : l.amount - l.amount / 1.1);
  const netAmount  = discountedSubtotal / 1.1;
  // Surcharge: apply first matching active rule for current payment method — on the DISCOUNTED subtotal.
  const surchargeAmt = useMemo(() => {
    if (!surchargeRules.length || !cart.length) return 0;
    const todayDow = new Date().getDay(); // 0=Sun, 6=Sat
    const rule = surchargeRules.find(r => {
      const methodMatch = !r.payment_type || r.payment_type === 'all' || r.payment_type === payMethod;
      const dayMatch = !r.day_of_week || r.day_of_week.length === 0 || r.day_of_week.includes(todayDow);
      return methodMatch && dayMatch;
    });
    if (!rule) return 0;
    return rule.amount_type === 'percent'
      ? Math.round(discountedSubtotal * (rule.amount / 100) * 100) / 100
      : rule.amount;
  }, [surchargeRules, payMethod, discountedSubtotal, cart.length]);

  const total      = discountedSubtotal + surchargeAmt + dayAmt;
  const tendered   = parseFloat(cashTendered) || 0;

  // POS user permission gates (set at cashier login, stored in localStorage)
  const posUserPerms = useMemo<Record<string, boolean>>(() => {
    try { const u = localStorage.getItem('aria_pos_user'); return u ? (JSON.parse(u).permissions ?? {}) : {} } catch { return {} }
  }, []);
  const canVoid = posUserPerms.can_void !== false;
  const roundedTotal = payMethod === 'cash' ? roundCash(total) : total;
  const tipAmt     = payMethod === 'cash' || payMethod === 'card' ? tips.of(roundedTotal, payMethod === 'cash') : 0;
  const due        = tipAmt > 0 ? Math.round((roundedTotal + tipAmt) * 100) / 100 : roundedTotal; // what is handed over; the sale itself is roundedTotal
  const change     = payMethod === 'cash' && tendered >= due ? tendered - due : 0;
  const splitCardAmt = payMethod === 'split' ? Math.max(0, total - (parseFloat(splitCash) || 0)) : 0;

  /* ─── Cart helpers ───────────────────────────────────────────── */
  function updateQty(key: string, qty: number) {
    if (qty <= 0) { SFX.remove(); setCart(c => c.filter(i => cartKey(i) !== key)); }
    else { SFX.tap(); setCart(c => c.map(i => cartKey(i) === key ? { ...i, qty } : i)); }
  }
  function confirmClear() { if (!cart.length) return; if (confirm('Clear the current sale?')) clearSale(); }
  const noteRef = useRef<HTMLTextAreaElement>(null);
  /** "Done" used to close the box and throw the note away. Tapping outside still cancels. */
  function saveNote() {
    const at = editNotesState?.index ?? -1, note = noteRef.current?.value.trim() ?? '';
    setCart(c => c.map((l, i) => i === at ? { ...l, item_notes: note || undefined } : l));
    setEditNotesState(null);
  }
  /** POS-1 — these belonged to the last customer: their table, their gift card, their deposit reference. */
  function forgetPayment() {
    setOrderType('takeaway'); setSelectedTable(null); setCustomerDetails(null);
    bills.setTarget(null); tips.clear();
    splitRef.current = null; giftRestRef.current = null; setGiftCardCode(''); setGiftCardBalance(null); setGiftCardError('');
    setDirectDepositRef(''); setDirectDepositName('');
  }
  /* ─── POS-2 — open tables and tabs (components/pos/open-bills) ─── */
  const bills = useOpenBills({ on: posFeatures.tables ?? takesTabs(businessType), businessId, servedBy, outletId: activeOutletId, posUserId, sessionId: registerSession?.id ?? null, sales: unsavedRef.current! });
  // M66 — the printer and the drawer. Called after a sale is on the screen; nothing waits for it.
  const hw = useTillHardware({ register: registerRef.current!, businessId, posUserId, businessName, seller: posSettings?.seller, mayOpenDrawer: posUserPerms.can_open_cash_drawer !== false });
  function payBill(bill: Bill, how: 'all' | 'split', take?: Record<string, number>) {
    setCart(toPay({ id: bill.id, label: bill.label, table_id: bill.table_id, paid: bill.part_payments.map(p => ({ method: p.method, amount: p.amount, tip: p.tip })) }, bill.lines, products, take));
    if (bill.table_id) { setSelectedTable({ id: bill.table_id, name: bill.label }); setOrderType('dine_in'); }
    bills.setSheet(null); bills.setTarget(null);
    if (window.innerWidth < 768) setMobileTab('cart');
    if (how === 'split') setShowSplitModal(true);
  }
  function repeatRound(bill: Bill) {
    const { order, soldOut } = lastRound(bill.lines, products, isSoldOut);
    if (soldOut.length) alert('Sold out, so left off: ' + soldOut.join(', '));
    setCart(order); takeOrderFor({ bill_id: bill.id, table_id: bill.table_id, name: bill.name, label: bill.label });
    if (window.innerWidth < 768) setMobileTab('cart');
  }
  function takeOrderFor(to: Target) { bills.setTarget(to); bills.setSheet(null); setSelectedTable(null); if (to.table_id) setOrderType('dine_in'); }
  function sendOrder(to: Target, rule: HoldRule) { if (bills.send(cart, to, rule, customerDetails?.notes)) { SFX.add(); clearSale(); } }
  const paidBefore = (): SplitShare[] => (billOf(cart)?.paid ?? []).map(p => ({ label: 'Paid earlier', amount: p.amount, tip: p.tip, method: p.method === 'cash' ? 'cash' : 'card', prior: true }));
  function payRest(method: 'cash' | 'card') {
    const left = Math.round((total - alreadyPaid(billOf(cart))) * 100) / 100;
    splitRef.current = [...paidBefore(), { label: 'Rest', amount: method === 'cash' ? roundCash(left) : left, tip: tips.of(left, method === 'cash'), method }];
    processSale();
  }
  function clearSale() {
    // POS-INTEGRITY-1 §2.3 — the cart's sale ref dies with the cart, so the NEXT customer can never
    // inherit this one's idempotency key and have their sale swallowed as a replay.
    saleRef.current = null;
    setCart([]); setCustomer(null); setSelectedItem(null);
    setCashTendered(''); setSplitCash(''); setCustomerSearch('');
    setDiscountMode(null); setDiscountVal('');
    setAgeVerified(false); setSuggestions([]);
    scamAckRef.current = 0; // SCAM-FIX-1 P2 — the answer belongs to this cart only
    setAppliedDiscounts([]); setManualDiscountAmt(0);
    setPendingRedemption(null);
    forgetPayment();
    try { sessionStorage.removeItem(CART_SESSION_KEY); } catch (e) { console.warn('[non-fatal]', e) }
    searchRef.current?.focus();
  }

  function triggerFly(fromEl: HTMLElement | null) {
    if (!fromEl || !cartAnchor.current || !flyRef.current) return;
    flyRef.current.fly(fromEl.getBoundingClientRect(), cartAnchor.current.getBoundingClientRect());
  }

  function addToCartDirect(p: Product, qty: number, variantLabel?: string, label?: string, mods: Modifier[] = [], fromEl?: HTMLElement | null, variantId?: string | null, variantName?: string | null) {
    if (fromEl) triggerFly(fromEl);
    const modPrice = mods.reduce((s, m) => s + (m.price_adjustment ?? 0), 0);
    const unitPrice = p.price + modPrice;
    const fullLabel = label ?? (variantLabel ? `${p.name} · ${variantLabel}` : p.name);
    setCart(c => {
      const key = `${p.id}::${fullLabel}`;
      const hit = c.find(i => cartKey(i) === key); // a line with a note has its own key, so it is left alone
      if (hit) return c.map(i => cartKey(i) === key ? { ...i, qty: i.qty + qty } : i);
      return [...c, { product: p, qty, label: fullLabel !== p.name ? fullLabel : undefined, variantLabel, modifierDetails: mods, unitPrice, discount_percent: 0, variant_id: variantId ?? null, variant_name: variantName ?? null }];
    });
    SFX.add();
    setSelectedItem(p.id);
    setLastAddedId(p.id);
    // Surface agent upsell if the added product has one and it's not already in cart
    if (p.agent_upsell_product_id) {
      const upsell = products.find(pr => pr.id === p.agent_upsell_product_id && !cart.some(c => c.product.id === pr.id));
      setAgentUpsellProduct(upsell ?? null);
    }
    // Track recent for SearchFirstLayout — additive
    setRecentProductIds(prev => [p.id, ...prev.filter(id => id !== p.id)].slice(0, 8));
    setSearch('');
    if (window.innerWidth < 768) setMobileTab('cart');
  }

  // Converts a ConfiguredCartItem (from ModifierModal) into the cart — cafe-only
  function addConfiguredItemToCart(item: ConfiguredCartItem) {
    const mods = item.selected_modifiers.map(sm => ({
      id: sm.modifier_id,
      name: sm.modifier_name,
      price_adjustment: sm.price,
      is_active: true,
      group_id: sm.group_id,
    } as any))
    const fakeProduct = {
      ...(cart.find(c => c.product.id === item.product_id)?.product ?? { id: item.product_id, name: item.product_name, price: item.base_price, is_active: true } as any),
      price: item.base_price,
    }
    addToCartDirect(fakeProduct, item.quantity, undefined, item.display_summary || item.product_name, mods)
  }

  async function getProductBatches(productId: string): Promise<Array<{ id: string; expiry_date: string; quantity_remaining: number }>> {
    if (!businessId) return []
    try {
      const res = await terminalActions.loadProductBatches(productId, businessId)
      const data = await res.json()
      return data.batches ?? []
    } catch { return [] }
  }

  /* ─── TILL-FIX-1 P1 — the item's menu (long-press, right-click, or a tap on a sold-out item) ── */
  function openProductMenu(p: Product, x: number, y: number) {
    setContextMenu({ product: p, x: Math.max(8, Math.min(x, window.innerWidth - 236)), y: Math.max(8, Math.min(y, window.innerHeight - 330)) });
  }
  const pressed = (t: EventTarget | null) => {
    const id = (t as HTMLElement | null)?.closest?.('[data-product-id]')?.getAttribute('data-product-id');
    return id ? products.find(p => p.id === id) ?? null : null;
  };
  function endPress() {
    if (press.current.timer) clearTimeout(press.current.timer);
    press.current.timer = null;
    if (press.current.fired) { press.current.fired = false; press.current.menuUntil = Date.now() + 400; }
  }
  const pressHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
      press.current.x = e.clientX; press.current.y = e.clientY;
      if (gridCustomising || e.button !== 0) return;
      const p = pressed(e.target);
      if (!p) return;
      if (press.current.timer) clearTimeout(press.current.timer);
      press.current.timer = setTimeout(() => {
        press.current.timer = null; press.current.fired = true; press.current.menuUntil = Date.now() + 60_000;
        openProductMenu(p, press.current.x, press.current.y);
      }, 500);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (press.current.timer && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) endPress();
    },
    onPointerUp: endPress, onPointerCancel: endPress,
    // The tap that ends a long-press must not also ring the item up.
    onClickCapture: (e: React.MouseEvent) => { if (Date.now() < press.current.menuUntil) { e.stopPropagation(); e.preventDefault(); } },
    onContextMenu: (e: React.MouseEvent) => {
      const p = gridCustomising ? null : pressed(e.target);
      if (!p) return;
      e.preventDefault();
      if (!press.current.fired) openProductMenu(p, e.clientX, e.clientY);
    },
  };
  async function setSoldOut(p: { id: string; name: string; status?: string | null }, soldOut: boolean) {
    const before = p.status ?? 'active';
    const show = (status: string) => setProducts(ps => ps.map(x => x.id === p.id ? { ...x, status } : x));
    show(soldOut ? 'sold_out' : 'active');
    try {
      const r = await terminalActions.setAvailability({ product_id: p.id, sold_out: soldOut });
      if (r.ok) return;
      const d = await r.json().catch(() => ({}));
      show(before); showToast(d.error || `${p.name} was not changed. Try again.`, 'error');
    } catch { show(before); showToast(`${p.name} was not changed: no connection.`, 'error'); }
  }

  const ringLabel = (code: string) => scaleLabels.handle(code, products, p => { SFX.scan(); void checkAndAddToCart(p); }, text => showToast(text, 'error', false)); // the next scan is the answer, so it goes by itself

  // knownNoOptions: the options sheet has just looked and found none (tapped before the list had loaded).
  async function checkAndAddToCart(p: Product, fromEl?: HTMLElement | null, knownNoOptions = false) {
    if (!p.is_active) return;
    // Sold out stops a NEW line only. What is already in the cart can always be paid for.
    if (isSoldOut(p)) {
      showToast(`${p.name} is marked sold out.`, 'info');
      openProductMenu(p, press.current.x || window.innerWidth / 2 - 110, press.current.y || window.innerHeight / 3);
      press.current.menuUntil = Date.now() + 60;
      return;
    }

    // Inline checks that never need network — instant
    if (p.is_schedule_drug && p.schedule_level) { setPharmPrompt({ product: p }); return; }
    if ((p as any).serial_tracked) { setSerialInput(''); setSerialPrompt({ product: p }); return; }
    if (p.is_weight_based && p.price_per_kg) { setWeightInput(''); setWeightModal({ product: p }); return; }
    if ((p as any).builder_type === 'sandwich') { setSandwichBuilderProduct(p); return; }
    // Bundle choice — show modal if agent has set a bundle deal for this product
    if (p.agent_bundle_product_id && p.agent_bundle_price) {
      const bundleProduct = products.find(pr => pr.id === p.agent_bundle_product_id);
      if (bundleProduct) { setBundleModal({ product: p, bundleProduct, bundlePrice: p.agent_bundle_price }); return; }
    }

    // POS-MODIFIER-SPEED-1 — tap→sheet-visible timing, dev-only console instrumentation.
    const __tapT0 = performance.now();

    // Check pre-loaded cache — no network needed for most products
    // hasVariants: true means "sizes not checked yet", so they are still asked about below.
    const cached = modifierCache.current[p.id] ?? (knownNoOptions ? { hasModifiers: false, hasVariants: true } : undefined);
    if (cached !== undefined) {
      if (!cached.hasModifiers && !cached.hasVariants) {
        // Cached: no modifiers, no variants — add directly. INSTANT.
        addToCartDirect(p, 1, undefined, undefined, [], fromEl);
        getProductBatches(p.id).then(batches => {
          const activeBatch = batches.find(b => b.quantity_remaining > 0 && new Date(b.expiry_date).getTime() > Date.now())
          if (activeBatch) setExpiryPrompt({ product_id: p.id, product_name: p.name, existing_batch: activeBatch, mode: 'confirm_existing', pending_date: activeBatch.expiry_date })
        }).catch(() => {})
        return;
      }
      if (cached.hasModifiers) {
        // POS-MODIFIER-SPEED-1 — sheet opens on the SAME tick as the tap: full
        // modifier data is already sitting in modifierGroupsCache from the boot-time
        // prefetch, so there's zero network on tap. Sprint H: checked for ALL industries.
        SFX.tap();
        setModifierPicker({ product: p, prefetchedGroups: modifierGroupsCache.current[p.id] });
        if (process.env.NODE_ENV !== 'production') {
          requestAnimationFrame(() => console.log('[POS perf] tap→sheet-visible:', (performance.now() - __tapT0).toFixed(2), 'ms (warm cache)'));
        }
        return;
      }
      // cached.hasVariants only (no modifiers) — fall through to cafe/variant checks below.
      // No network needed here either: cache already told us there are no modifier groups.
    } else {
      // POS-MODIFIER-SPEED-1 — total cache miss (race during POS boot): open the sheet
      // INSTANTLY with a skeleton rather than blocking on a fetch first. ModifierPickerModal
      // fetches for itself as a fallback and resolves to the truth, including the
      // "no modifiers for this product" case if that's what it turns out to be.
      SFX.tap();
      setModifierPicker({ product: p });
      if (process.env.NODE_ENV !== 'production') {
        requestAnimationFrame(() => console.log('[POS perf] tap→sheet-visible:', (performance.now() - __tapT0).toFixed(2), 'ms (cold cache — skeleton shown)'));
      }
      return;
    }
    // Cafe routing — Sprint C: sandwich builder, Sprint A: modifier modal
    if (foodVenue) {
      // Fall through to modifier modal if groups attached
      try {
        const modRes = await terminalActions.loadProductModifiers(p.id)
        if (modRes.ok) {
          const modData = await modRes.json()
          if ((modData.data ?? []).length > 0) {
            setModifierModalProduct(p)
            return
          }
        }
      } catch { /* fall through to existing behavior */ }
    }
    setVariantLoading(true);
    try {
      const res = await terminalActions.loadVariants(p.id);
      if (res.ok) {
        const d = await res.json();
        const rawVariants: any[] = d.variants ?? [];
        const modLinks: ModifierLink[] = d.modifiers ?? [];
        const mods = modLinks.map((l: ModifierLink) => l.pos_modifiers).filter(Boolean);
        // Simple variants have a numeric `price` field; group variants have a `values` array
        const isSimple = rawVariants.length > 0 && !Array.isArray(rawVariants[0]?.values);
        if (isSimple) {
          setSimplePriceModal({ product: p, variants: rawVariants as SimpleVariant[] });
          setVariantLoading(false); return;
        }
        const groups = rawVariants as VariantGroup[];
        if (groups.length > 0 || mods.length > 0) {
          setVariantModal({ product: p, variantGroups: groups, modifiers: mods });
          setSelectedVariants({}); setSelectedMods({}); setVariantQty(1);
          setVariantLoading(false); return;
        }
      }
    } catch { /* fall through */ }
    setVariantLoading(false);
    addToCartDirect(p, 1, undefined, undefined, [], fromEl);
    // Non-blocking expiry check after adding to cart
    getProductBatches(p.id).then(batches => {
      const activeBatch = batches.find(b =>
        b.quantity_remaining > 0 && new Date(b.expiry_date).getTime() > Date.now()
      )
      if (activeBatch) {
        setExpiryPrompt({ product_id: p.id, product_name: p.name, existing_batch: activeBatch, mode: 'confirm_existing', pending_date: activeBatch.expiry_date })
      } else if (isStockTracked(p) && !knownNoOptions) { // a loaded list never asks this either
        setExpiryPrompt({ product_id: p.id, product_name: p.name, existing_batch: null, mode: 'ask_new', pending_date: '' })
      }
    }).catch(() => {})
  }

  function confirmVariantSelection() {
    if (!variantModal) return;
    const p = variantModal.product;
    const variantParts: string[] = [];
    let priceDelta = 0;
    for (const g of variantModal.variantGroups) {
      const sel = selectedVariants[g.id];
      if (sel) {
        variantParts.push(sel);
        if (g.affects_price && g.price_map[sel] != null) priceDelta += g.price_map[sel] - p.price;
      }
    }
    const selectedModList = variantModal.modifiers.filter(m => selectedMods[m.id]);
    const allParts = [...variantParts, ...selectedModList.map(m => m.name)];
    const label = allParts.length > 0 ? `${p.name} · ${allParts.join(' · ')}` : p.name;
    const effectivePrice = Math.max(0, p.price + priceDelta + selectedModList.reduce((s, m) => s + (m.price_adjustment ?? 0), 0));
    addToCartDirect({ ...p, price: effectivePrice }, variantQty, variantParts.join(' / ') || undefined, label, selectedModList);
    setVariantModal(null);
  }

  function addVariantToCart(product: Product, variant: SimpleVariant) {
    const price = variant.price ?? product.price;
    addToCartDirect(
      { ...product, price }, 1, variant.name,
      `${product.name} · ${variant.name}`,
      [], null, variant.id, variant.name,
    );
    setSimplePriceModal(null);
  }

  /* ─── Aria chat ──────────────────────────────────────────────── */
  async function sendAriaChat() {
    if (!chatInput.trim() || chatLoading || !businessId) return;
    const msg = chatInput.trim();
    setChatInput('');
    setChatMessages(m => [...m, { role: 'user', content: msg, ts: Date.now() }]);
    setChatLoading(true);
    try {
      const res = await terminalActions.askAria({ message: msg, business_id: businessId, pos_user_id: posUserId });
      const data = await res.json();
      setChatMessages(m => [...m, { role: 'assistant', content: data.message || '', structured: data, ts: Date.now() }]);
    } catch {
      setChatMessages(m => [...m, { role: 'assistant', content: 'Connection error — try again.', ts: Date.now() }]);
    }
    setChatLoading(false);
  }

  function handleAriaAction(action: string, data: Record<string, unknown>) {
    switch (action) {
      case 'create_promotion': window.location.href = '/pos/promotions'; break;
      case 'reorder_product':
      case 'open_orders':
      case 'create_order': window.location.href = '/pos/orders'; break;
      case 'view_report': window.location.href = '/pos/reports/sales'; break;
      case 'view_products': window.location.href = '/pos/products'; break;
      case 'adjust_stock': window.location.href = '/pos/stocktake'; break;
      case 'close_register': window.location.href = '/pos/close'; break;
      case 'run_autopilot': window.location.href = '/dashboard/autopilot'; break;
      case 'competitor_scan': window.location.href = '/pos/competitors'; break;
      default: console.log('[aria action]', action, data);
    }
  }

  /* ─── Custom item / Note ────────────────────────────────────── */
  function addCustomItemToCart() {
    const price = parseFloat(customItemForm.price) || 0;
    const qty   = parseInt(customItemForm.qty) || 1;
    if (!customItemForm.desc.trim()) return;
    if (!customItemForm.isNote && price <= 0) return;
    const fakeProduct: Product = {
      id: `custom-${Date.now()}`,
      name: customItemForm.isNote ? `📝 ${customItemForm.desc}` : customItemForm.desc,
      sku: null, barcode: null,
      price: customItemForm.isNote ? 0 : price,
      cost_price: 0,
      tax_rate: customItemForm.taxable ? 10 : 0,
      stock_quantity: 999, low_stock_threshold: 0,
      track_stock: false, is_active: true,
      category_id: null,
    };
    addToCartDirect(fakeProduct, qty);
    setCustomItemForm({ desc: '', price: '', qty: '1', taxable: true, isNote: false });
    setShowCustomItem(false);
  }

  /* ─── Refund search & process ────────────────────────────────── */
  async function searchRefundSales(q: string) {
    if (q.length < 2) { setRefundResults([]); return; }
    try {
      const res = await terminalActions.searchSales(q);
      const d = await res.json();
      setRefundResults(d.sales ?? []);
    } catch { setRefundResults([]); }
  }
  /**
   * POS-1 — a refund goes through the return engine (/api/pos/returns, in ReturnModal): it checks the owner's
   * limit, puts stock back, and is saved before anyone is told. It used to be posted as a sale with minus
   * amounts, which the database refuses, while the till said "processed".
   */
  async function openRefund(sale: { id: string }) {
    if (processingRefund) return;
    setProcessingRefund(true);
    try {
      const r = await terminalActions.loadSale(sale.id);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.sale) alert('This sale could not be opened. ' + (d.error ?? 'Try again.'));
      else if (d.sale.status !== 'completed') alert('This sale is ' + d.sale.status + ', so it cannot be refunded.');
      else { setRefundItems({}); setRefundSale(d.sale); }
    } catch { alert('No connection, so this sale could not be opened. A refund has to be saved first: try again when the till is online.'); }
    setProcessingRefund(false);
  }
  function refundDone(r: { return_number: string; total_refund: number; store_credit_code?: string | null; tenders?: Record<string, number>; warnings?: string[] }) {
    setShowRefundModal(false);
    setRefundSale(null); setRefundItems({}); setRefundSearch(''); setRefundResults([]);
    const back = Object.entries(r.tenders ?? {}).filter(([, n]) => n > 0).map(([m, n]) => `A$${n.toFixed(2)} ${m === 'cash' ? 'from the drawer' : 'to ' + tenderLabel(m).toLowerCase()}`).join(', ');
    alert([`Refund of A$${r.total_refund.toFixed(2)} saved (${r.return_number}).`, back && !r.store_credit_code ? 'Give back: ' + back + '.' : '',
      r.tenders?.card || r.tenders?.eftpos ? 'Do the card refund on your card machine: the till does not do it.' : '',
      r.store_credit_code ? 'Credit note code: ' + r.store_credit_code : '', ...(r.warnings ?? [])].filter(Boolean).join('\n'));
    if ((r.tenders?.cash ?? 0) > 0) hw.opened();
    refreshProducts();
  }
  /** Stock after a refund, and prices that changed while the till was open (happy hour, a scheduled price). */
  function refreshProducts() {
    terminalActions.loadProducts().then(x => x.json()).then(d => { if (d.products?.length) setProducts(d.products); if (d.business_id) { setBusinessType(toBusinessType(d.business_type, d.business_subtype)); rememberKind(d); } pricesRef.current?.take(d); }).catch(() => {});
  }
  // POS-1 — the till read its prices once, when it was opened. What is already in the cart keeps its price.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') refreshProducts(); }, 5 * 60_000);
    window.addEventListener('aria-till-refresh', refreshProducts);
    return () => { clearInterval(t); window.removeEventListener('aria-till-refresh', refreshProducts); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ─── Cashier switch ─────────────────────────────────────────── */
  async function switchCashier() {
    if (!cashierName.trim() || !registerSession) return;
    setSwitchingCashier(true);
    try {
      await terminalActions.switchCashier({ session_id: registerSession.id, cashier_name: cashierName.trim() });
      setRegisterSession({ ...registerSession, opened_by: cashierName.trim() });
      setShowCashierModal(false); setCashierName('');
    } catch { /* silent */ }
    setSwitchingCashier(false);
  }

  /* ─── Park sale ──────────────────────────────────────────────── */
  async function parkSale() {
    if (!cart.length) return;
    const label = prompt('Label for parked sale (optional):') ?? undefined;
    // POS-1 — the cart is cleared only once the bill is held. A refusal used to clear it anyway, and the bill was gone.
    try {
      const held = await terminalActions.parkSale({ label, items: cart, customer_id: customer?.id ?? null, subtotal: +subtotal.toFixed(2), total: +total.toFixed(2) });
      if (!held.ok) { alert('This bill was not held. It is still in the cart: try again.'); return; }
    } catch { alert('No connection, so this bill was not held. It is still in the cart.'); return; }
    const r = await terminalActions.loadParked().then(r => r.json()).catch(() => null);
    if (r?.parked_sales) setParkedSales(r.parked_sales);
    clearSale();
  }

  /* ─── Save as Layby — additive ───────────────────────────────── */
  const layby = useLaybyDeposit();
  const laybyTotal = total - dayAmt; // a layby is paid off over many days: the day it is started on adds nothing
  async function saveLayby() {
    if (!customer) { alert('Please select a customer before creating a layby.'); return; }
    if (!cart.length) return;
    // POS-2 — the deposit is money: how it was paid goes with it, and the cart stays until the layby is saved.
    if (!layby.method) { layby.setError('Choose cash or card for the deposit.'); return; }
    setLaybyLoading(true);
    const depositAmt = parseFloat(laybyDeposit) || laybyTotal * 0.2;
    const dueDefault = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
    const saved = await terminalActions.createLayby({
        id: layby.id(), deposit_method: layby.method,
        customer_id: customer.id,
        deposit_cents: Math.round(depositAmt * 100),
        paid_cents: Math.round(depositAmt * 100),
        total_cents: Math.round(laybyTotal * 100),
        due_date: laybyDueDate || dueDefault,
        notes: laybyNotes || null,
        items: cart.map(i => ({ product_id: i.product.id, product_name: i.label ?? i.product.name, qty: i.qty, unit_price: i.unitPrice })),
        status: 'active',
      }).then(async r => r.ok ? null : ((await r.json().catch(() => ({}))).error ?? 'The layby was not saved. Try again.'), () => 'No connection, so the layby was not saved. Press Save again when the till is online.');
    setLaybyLoading(false);
    if (saved) { layby.setError(saved); return; }
    layby.done();
    setShowLaybyModal(false);
    setLaybyDeposit('');
    setLaybyDueDate('');
    setLaybyNotes('');
    clearSale();
  }
  async function restoreParked(p: ParkedSale) {
    if (cart.length && !confirm('The cart has items in it. Replace them with this held bill?')) return;
    // POS-1 — if it cannot be taken off the list, another till has it: put the cart back, or it is paid twice.
    const before = cart;
    setCart(p.items); takenOffRef.current.clear();
    const undo = (why: string) => { setCart(before); alert(why); };
    try {
      const taken = await terminalActions.deleteParked(p.id);
      if (!taken.ok) { const d = await taken.json().catch(() => ({})); undo(d.error ?? 'This bill could not be opened. Try again.'); return; }
    } catch { undo('No connection, so this bill could not be opened.'); return; }
    const r = await terminalActions.loadParked().then(r => r.json()).catch(() => null);
    if (r?.parked_sales) setParkedSales(r.parked_sales);
    setShowParked(false);
  }

  /* ─── Register ───────────────────────────────────────────────── */
  async function openRegister() {
    setOpeningRegister(true); setRegisterError(null);
    try {
      const r = await registerRef.current!.open({ opening_float: parseFloat(openingFloat) || 0, outlet_id: activeOutletId });
      if (r.error) { setRegisterError(r.error); setOpeningRegister(false); return; }
      if (r.kept) setRegisterSession(registerRef.current!.now<RegisterSession>(null)); else await loadRegister();
      setShowRegisterModal(false);
    } catch { setRegisterError('Failed to open register — check connection'); }
    setOpeningRegister(false);
  }
  const [closingDay, setClosingDay] = useCloseDay(registerSession); // M34
  async function closeRegister() {
    if (!registerSession) return;
    setClosingRegister(true); setRegisterError(null);
    try {
      const r = await registerRef.current!.close({ session_id: registerSession.id, closing_float: parseFloat(closingFloat) || 0 });
      if (r.error) { setRegisterError(r.error); setClosingRegister(false); return; }
      if (r.kept) setRegisterSession(registerRef.current!.now<RegisterSession>(registerSession)); else await loadRegister();
      setShowCloseModal(false); setClosingFloat('');
    } catch { setRegisterError('Failed to close register — check connection'); }
    setClosingRegister(false);
  }

  /* ─── Process sale ───────────────────────────────────────────── */
  const checkGiftCard = async () => {
    if (!giftCardCode.trim() || !businessId) return;
    setGiftCardChecking(true);
    setGiftCardError('');
    setGiftCardBalance(null);
    try {
      const res = await terminalActions.checkGiftCard(giftCardCode.trim());
      const d = await res.json();
      if (d.valid && d.card) {
        setGiftCardBalance(d.card.balance);
      } else {
        setGiftCardError(d.error || 'Gift card not found');
      }
    } catch {
      setGiftCardError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'No connection, so the balance cannot be checked. Take another payment.' : 'Could not check gift card');
    }
    setGiftCardChecking(false);
  };

  /** `idJustChecked`: the ID button calls this in the same tick it sets ageVerified, before the new value is readable. */
  async function processSale(idJustChecked = false) {
    if (!cart.length || processing) return;
    if (roundedTotal <= 0 && !rewardPaysAll) {
      alert('Cannot process a $0 sale. Please set prices on all items.');
      return;
    }
    const bill = billOf(cart);
    if (alreadyPaid(bill) > 0 && !splitRef.current) { alert(`A$${alreadyPaid(bill).toFixed(2)} of this bill is already paid. Go back to the order and use "Rest in cash" or "Rest by card".`); return; }
    // M224 — outside the hours the licence allows: reads memory only, and is nothing at all when no hours are set.
    const outside = idJustChecked ? null : alcoholStop(cart.map(i => i.product));
    if (outside && !(await askAlcoholHours(outside))) return;
    // Age restriction gate — require ID check confirmation before proceeding
    const hasAgeRestricted = cart.some(i => i.product.is_age_restricted);
    if (hasAgeRestricted && !ageVerified && !idJustChecked) {
      setShowAgeModal(true);
      return;
    }
    // SCAM-FIX-1 P2 — gift cards over the owner's amount: pause and ask before continuing. Pure,
    // synchronous, on data already in the browser — nothing is awaited here.
    if (shouldPauseGiftCardSale(cart.map(i => ({ name: i.product.name, categoryName: i.product.pos_categories?.name ?? null, lineTotal: i.unitPrice * i.qty * (1 - (i.discount_percent ?? 0) / 100) })), giftCardWarnAmount, scamAckRef.current)) {
      setShowScamPause(true);
      return;
    }
    // POS-1 — a gift card or credit note is money held somewhere else: it can only be spent while the till can
    // ask. It pays what it has; the rest needs another tender (giftRestRef, set by the button for it).
    let gift: { onCard: number; rest: number; restOn: 'cash' | 'card' | null } | null = null;
    if (payMethod === 'gift_card' && !trainingMode && !splitRef.current) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setGiftCardError('No connection, so the balance cannot be checked. Take another payment for this sale.');
        return;
      }
      const onCard = Math.round(Math.min(giftCardBalance ?? 0, roundedTotal) * 100) / 100;
      const short = Math.round((roundedTotal - onCard) * 100) / 100;
      const restOn = short > 0 ? giftRestRef.current : null;
      if (onCard <= 0 || (short > 0 && !restOn)) { setGiftCardError(onCard <= 0 ? 'Check the gift card first.' : `This card is A$${short.toFixed(2)} short. Choose how the rest is paid.`); return; }
      gift = { onCard, rest: restOn === 'cash' ? roundCash(short) : short, restOn };
    }
    if (payMethod === 'account' && !splitRef.current && !house.account) { alert('Put a customer with an account on this sale first, or choose another way to pay.'); return; }
    const shares = splitRef.current;
    setProcessing(true);

    // Training mode — skip API entirely, show success animation only
    if (trainingMode) {
      SFX.ching();
      const cartSnapshot = [...cart, ...dayCart];
      const customerSnapshot = customer;
      setShowReceipt({
        id: 'TRAINING-' + Date.now(),
        total_amount: roundedTotal,
        payment_method: 'training',
        sale_number: 'TRAINING',
        cartSnapshot,
        customerSnapshot,
        businessName,
        is_training: true,
      });
      setTerminalView('confirm');
      clearSale();
      setProcessing(false);
      return;
    }

    // Capture all ephemeral values before clearSale zeros them
    const t0Sale = performance.now();
    const cartSnapshot = [...cart, ...dayCart];
    const customerSnapshot = customer;
    const shared = (m: 'cash' | 'card' | 'account') => Math.round(addUp(shares ?? [], x => x.method === m ? x.amount : 0) * 100) / 100;
    const capturedTotal = shares ? Math.round((shared('cash') + shared('card') + shared('account')) * 100) / 100 : gift ? Math.round((gift.onCard + gift.rest) * 100) / 100 : roundedTotal;
    const capturedChange = change;
    const capturedTip = shares ? addUp(shares, x => x.tip) : gift ? 0 : tipAmt;
    const capturedSplitCash = shares ? shared('cash') : gift ? (gift.restOn === 'cash' ? gift.rest : 0) : parseFloat(splitCash) || 0;
    const capturedSplitCardAmt = shares ? shared('card') : gift ? (gift.restOn === 'card' ? gift.rest : 0) : splitCardAmt;
    const capturedPayMethod: PayMethod = shares || gift?.restOn ? 'split' : payMethod;
    const capturedSubtotal = subtotal + dayAmt;
    const capturedDiscount = promoDiscount; // BUGFIX-POS-4 FIX 1 — real $ off, now charged + recorded
    const capturedTaxAmount = taxAmount;
    const capturedTendered = tendered;
    const capturedAppliedDiscounts = allDiscounts ?? [];
    const capturedAgeVerified = ageVerified || idJustChecked;
    const capturedServedBy = servedBy || null;
    const capturedPosUserId = posUserId;
    const capturedGiftCardCode = giftCardCode;
    const capturedDirectDepositRef = directDepositRef;
    const capturedBusinessId = businessId;
    const capturedBusinessName = businessName;
    const capturedSessionId = registerSession?.id ?? null;
    // A reward whose item is not on this bill took nothing off, so it takes no points.
    const capturedPendingRedemption = paysFor(pendingRedemption?.items) && !(rewardOff > 0) ? null : pendingRedemption;
    const capturedOutletId = typeof window !== 'undefined' ? localStorage.getItem('pos_outlet_id') || null : null;
    // POS-INTEGRITY-1 §2.3 — derived from the business operation, never freshly generated per
    // attempt. Minted on the first pay press for this cart and captured here BEFORE clearSale()
    // wipes it, so every retry of THIS submission carries the same key and the unique index
    // idx_pos_sales_biz_idempotency_key collapses duplicates into one sale.
    if (!saleRef.current) {
      saleRef.current = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
    // The spec's key shape is sale-${businessId}-${registerId}-${clientSaleRef}. RegisterSession
    // (declared at :101) carries no register_id — only its own id — so the OPEN SESSION's id is
    // used as the register component. It is the correct granularity (one open session per register)
    // and it is a real field; inventing a register_id that does not exist would not compile.
    const capturedRegisterKey = capturedSessionId ?? 'noreg';
    const capturedIdempotencyKey = 'sale-' + capturedBusinessId + '-' + capturedRegisterKey + '-' + saleRef.current;
    // POS-1 — how it is served, where, and for whom. Chosen on screen and never sent, so every order was
    // "Takeaway" in the kitchen. An ordinary takeaway or shop sale sends nothing new.
    const orderContext: Record<string, string | string[] | null> = selectedTable || orderType !== 'takeaway' || customerDetails?.name || customerDetails?.notes ? {
      order_type: selectedTable ? 'dine_in' : orderType, table_id: selectedTable?.id ?? null,
      table_label: docketLabel({ orderType, table: selectedTable ? bills.nameWith(selectedTable.id, selectedTable.name) : null, name: customerDetails?.name }),
      ...(selectedTable && bills.moreFor(selectedTable.id).length > 0 ? { more_table_ids: bills.moreFor(selectedTable.id) } : {}),
      ...(customerDetails ? { customer_name: customerDetails.name || null, customer_phone: customerDetails.phone || null, pickup_time: customerDetails.pickup_time || null, notes: customerDetails.notes || null } : {}),
    } : {};
    const saleBody = JSON.stringify({
      idempotency_key: capturedIdempotencyKey,
      items: withBillLines(cartSnapshot, cartSnapshot.map(i => ({
        product_id: i.product.id, product_name: i.label ?? i.product.name, product_sku: i.product.sku,
        quantity: i.qty, unit_price: i.unitPrice, tax_rate: i.product.tax_rate ?? 10,
        tax_code_id: i.product.tax_code_id ?? null,
        additional_tax_code_ids: i.product.additional_tax_code_ids ?? [],
        category_id: i.product.category_id ?? null,
        discount_percent: i.discount_percent ?? 0,
        line_total: +(i.unitPrice * i.qty * (1 - (i.discount_percent ?? 0) / 100)).toFixed(2),
        variant_label: i.variantLabel ?? null,
        variant_id: i.variant_id ?? null,
        variant_name: i.variant_name ?? null,
        modifiers: i.modifierDetails?.map(m => ({ id: m.id, name: m.name, price_cents: Math.round(m.price_adjustment * 100) })) ?? [],
        ...sentPrice(i),
        ...(i.item_notes ? { item_notes: i.item_notes } : {}),
        ...(i.seat ? { seat_number: i.seat } : {}), ...(i.course ? { course: i.course } : {}),
      }))),
      customer_id: customerSnapshot?.id ?? null, payment_method: capturedPayMethod,
      served_by: capturedServedBy,
      pos_user_id: capturedPosUserId,
      applied_discounts: capturedAppliedDiscounts,
      subtotal: +capturedSubtotal.toFixed(2), tax_amount: +capturedTaxAmount.toFixed(2),
      discount_amount: +capturedDiscount.toFixed(2), total_amount: +capturedTotal.toFixed(2),
      cash_tendered: capturedPayMethod === 'cash' ? capturedTendered : null,
      change_given: capturedPayMethod === 'cash' ? +capturedChange.toFixed(2) : null,
      split_cash: capturedPayMethod === 'split' ? capturedSplitCash : null,
      split_card: capturedPayMethod === 'split' ? +capturedSplitCardAmt.toFixed(2) : null,
      outlet_id: capturedOutletId, session_id: capturedSessionId,
      age_verified: capturedAgeVerified,
      ...(!shares && capturedTip > 0 ? { tip_amount: capturedTip } : {}),
      ...(gift ? { gift_card_code: capturedGiftCardCode, gift_card_amount: gift.onCard } : {}),
      ...(gift?.restOn ? { split_payments: [{ method: 'gift_card', amount: gift.onCard }, { method: gift.restOn, amount: gift.rest }] } : {}),
      ...(capturedPayMethod === 'direct_deposit' ? { direct_deposit_ref: capturedDirectDepositRef } : {}),
      ...(accountTokenRef.current ? { account_manager_token: accountTokenRef.current } : {}),
      ...(shares ? { split_payments: shares.map(x => ({ method: x.method, amount: x.amount, tip: x.tip, reference: x.label, ...(x.prior ? { prior: true } : {}) })) } : {}),
      ...(bill ? { open_bill: { id: bill.id } } : {}),
      ...orderContext,
    });

    const receiptId = 'TEMP-' + Date.now();
    try {
      // Optimistic stock decrement — local state only, instant
      setProducts(ps => ps.map(p => {
        const item = cartSnapshot.find(i => i.product.id === p.id);
        if (!item || !isStockTracked(p)) return p;
        return { ...p, stock_quantity: Math.max(0, p.stock_quantity - item.qty) };
      }));
      // Show optimistic receipt immediately — UI unblocked before API call
      setShowReceipt({
        id: receiptId,
        total_amount: capturedTotal,
        ...(capturedTip > 0 ? { tip_total: capturedTip } : {}),
        payment_method: capturedPayMethod,
        sale_number: '…',
        cartSnapshot,
        customerSnapshot,
        businessName: capturedBusinessName,
      });
      setTerminalView('confirm');
      clearSale();
    } finally { setProcessing(false); }
    SFX.ching();

    // Customer display signal — immediate
    try {
      const changeCents = capturedPayMethod === 'cash' ? Math.round(capturedChange * 100) : 0;
      const completePayload = JSON.stringify({
        status: 'complete', business_name: capturedBusinessName, change_cents: changeCents,
        customer_name: customerSnapshot?.name ?? null,
        loyalty_earned: Math.floor(capturedTotal), timestamp: Date.now(),
      });
      localStorage.setItem('aria_display_state', completePayload);
      localStorage.setItem('aria_pos_display_state', completePayload);
      try {
        const bc = new BroadcastChannel('aria-pos-display');
        bc.postMessage({
          type: 'sale_completed',
          items: cartSnapshot.map((i: any) => ({ name: i.product?.name ?? i.label ?? '', category: i.product?.category ?? '', price: i.unitPrice ?? i.unit_price ?? 0, quantity: i.qty ?? i.quantity ?? 1 })),
          customer_name: customerSnapshot?.name ?? null,
          total: capturedTotal, points_earned: Math.floor(capturedTotal),
        });
        bc.close();
      } catch { /* BroadcastChannel not available */ }
      setTimeout(() => {
        try {
          const idlePayload = JSON.stringify({ status: 'idle', business_name: capturedBusinessName, timestamp: Date.now() });
          localStorage.setItem('aria_display_state', idlePayload);
          localStorage.setItem('aria_pos_display_state', idlePayload);
        } catch (e) { console.warn('[non-fatal]', e) }
      }, 4500);
    } catch (e) { console.warn('[non-fatal]', e) }

    // TILL-FIX-1 P3 — the receipt is already up. Keep the sale on this device, then send it. It leaves
    // the device only when the server has confirmed it; otherwise the bar at the top says so and it is
    // sent again with the same key. This used to be one try whose failure nobody was told about.
    unsavedRef.current?.add(capturedIdempotencyKey, saleBody, {
      business_id: capturedBusinessId, receipt_id: receiptId, total: capturedTotal,
      item_count: cart.reduce((s, i) => s + i.qty, 0), payment_method: capturedPayMethod,
      customer: customerSnapshot?.id ? { id: customerSnapshot.id, name: customerSnapshot.name ?? null } : null,
      served_by: capturedServedBy, outlet_id: capturedOutletId, table_label: typeof orderContext.table_label === 'string' ? orderContext.table_label : null,
      redemption: capturedPendingRedemption && customerSnapshot?.id
        ? { rule_id: capturedPendingRedemption.rule_id, points_delta: capturedPendingRedemption.points_delta, stamps_delta: capturedPendingRedemption.stamps_delta, reward_redeemed: capturedPendingRedemption.reward_redeemed }
        : null,
      ...(shares ? { shares } : {}),
      ...(bill ? { bill_id: bill.id } : {}),
    });
    { const on = onAccountCents({ payment_method: capturedPayMethod, total: capturedTotal, ...(shares ? { shares } : {}) }); if (on > 0 && customerSnapshot) house.sold(customerSnapshot.id, on, capturedIdempotencyKey); accountTokenRef.current = null; if (capturedPayMethod === 'account') setPayMethod('card'); } // the next customer does not start on somebody's account
    sayBigDiscount(cartSnapshot, manualDiscountAmt);
    hw.sold({ id: receiptId, total_amount: capturedTotal, tip_total: capturedTip, payment_method: capturedPayMethod, sale_number: '…', served_by: capturedServedBy, created_at: new Date().toISOString(), cartSnapshot, customerSnapshot,
      ...(capturedPayMethod === 'cash' ? { cash_tendered: capturedTendered, change_given: capturedChange } : {}) },
      capturedPayMethod === 'cash' || (capturedPayMethod === 'split' && capturedSplitCash > 0));
  }

  /**
   * What follows a sale the server has confirmed — straight away, or after a retry, or after a reload.
   * Every step is safe to run twice: each one is recorded against the sale. A lost connection throws, so
   * the entry stays and the steps run again; a refusal is told to staff, because repeating it will not help.
   */
  async function afterSave(sale: SavedSale, after: AfterSaleContext) {
        const d = { sale };
        const { total: capturedTotal, business_id: capturedBusinessId, served_by: capturedServedBy, outlet_id: capturedOutletId, customer: customerSnapshot, redemption: capturedPendingRedemption, payment_method: capturedPayMethod } = after;
        const capturedCustomerDetails = { name: after.table_label };
        // Only this sale's own receipt: by now another customer's may be on screen.
        setShowReceipt((prev: any) => prev && prev.id === after.receipt_id ? { ...sale, cartSnapshot: prev.cartSnapshot, customerSnapshot: prev.customerSnapshot, businessName: prev.businessName } : prev);
        hw.saved(after.receipt_id, sale);
        if (sale.register_closed) registerRef.current!.lateSale(sale.register_closed as LateForRegister, sale.id);
        setRecentSales(prev => prev.some(r => r.id === sale.id) ? prev : [{ id: sale.id, total: capturedTotal, items: after.item_count, time: new Date() }, ...prev].slice(0, 5));
        // KDS auto-fire (non-blocking) — belt-and-braces alongside the reliable server-side call
        // /api/pos/sale now makes itself (KDS-FIX-1); fireKdsTickets is idempotent so this is
        // safe as a redundant trigger, not the sole one. Item identity is resolved server-side
        // from sale_id now, never trusted from the client — no items field needed here.
        terminalActions.fireKitchenTicket({
            sale_id: d.sale.id, outlet_id: capturedOutletId ?? null,
            table_label: capturedCustomerDetails?.name ?? null,
          }).catch(() => {});
        // SECURITY-CRITICAL-2 item 1 — the four money-moving calls below (loyalty earn, loyalty
        // redeem, store-credit spend, split-payment records) used to be fire-and-forget with only
        // a `.catch(() => {})` network-error guard: an HTTP error response (4xx/5xx) is not a
        // rejected promise, so a failed deduction/credit was swallowed identically to a dropped
        // network call, leaving the customer's real balance out of sync with what the receipt
        // already showed — invisibly. Each call is now awaited and its response checked; any
        // failure is pushed into `moneyMoveFailures` and surfaced as a persistent error toast plus
        // a console.error, naming the exact manual correction staff need to make, instead of
        // vanishing. The sale itself is already committed by this point, so these stay
        // best-effort (we don't roll back a shown receipt) — the fix is making failure visible and
        // actionable, not making it impossible.
        const saleLabel = d.sale.sale_number ?? d.sale.id;
        const moneyMoveFailures: string[] = [];
        let noConnection = false;

        // Loyalty earn
        if (customerSnapshot?.id && capturedBusinessId) {
          try {
            const er = await terminalActions.earnLoyalty({ sale_id: d.sale.id, customer_id: customerSnapshot.id, business_id: capturedBusinessId, sale_total: capturedTotal });
            if (!er.ok) moneyMoveFailures.push(`Loyalty points were NOT credited for ${customerSnapshot.name ?? 'this customer'} — sale ${saleLabel}. Credit manually if needed.`);
          } catch { noConnection = true; }
        }
        // Loyalty redemption — deducted ONLY after sale confirmed (void-safe: no sale_id = no deduction)
        if (capturedPendingRedemption && customerSnapshot?.id) {
          try {
            const rr = await terminalActions.redeemLoyalty({
                customer_id: customerSnapshot.id,
                sale_id: d.sale.id,
                type: 'redeem',
                points_delta: capturedPendingRedemption.points_delta,
                stamps_delta: capturedPendingRedemption.stamps_delta,
                reward_redeemed: capturedPendingRedemption.reward_redeemed,
                rule_id: capturedPendingRedemption.rule_id,
              });
            if (!rr.ok) moneyMoveFailures.push(`Reward redemption was NOT deducted for ${customerSnapshot.name ?? 'this customer'} — sale ${saleLabel}. They can redeem it again unless corrected manually.`);
          } catch { noConnection = true; }
        }
        // Preload (store credit) spend — deduct after sale committed so we have the sale_id
        if (capturedPayMethod === 'preload' && customerSnapshot?.id) {
          try {
            const pr = await terminalActions.spendPreload({ customer_id: customerSnapshot.id, amount: capturedTotal, sale_id: d.sale.id });
            if (!pr.ok) moneyMoveFailures.push(`Store credit was NOT deducted for ${customerSnapshot.name ?? 'this customer'} — sale ${saleLabel}, $${capturedTotal.toFixed(2)}. Correct their balance manually.`);
          } catch { noConnection = true; }
        }
        // POS-1 — who paid which share, for the group's history. The money is already on the sale.
        if (after.shares?.length) {
          try {
            const sr = await terminalActions.recordShares({ sale_id: d.sale.id, paid: true, group_id: after.shares[0].group_id ?? null, splits: after.shares.map(x => ({ split_method: 'by_amount', person_label: x.label, group_member_id: x.group_member_id ?? null, subtotal: x.amount, tip_amount: x.tip, total_amount: Math.round((x.amount + x.tip) * 100) / 100 })) });
            if (!sr.ok && sr.status !== 409) console.error('[split] shares not recorded', sr.status);
          } catch { noConnection = true; }
        }
        // POS-INTEGRITY-1 — THE SPLIT-PAYMENT POST THAT USED TO LIVE HERE WAS A DUPLICATE WRITE,
        // and it was corrupting money data in production.
        //
        // This block POSTed cash and card lines to /api/pos/sale-payments AFTER /api/pos/sale had
        // already returned — but createSale() writes those same two lines itself, from the
        // split_cash/split_card this very request sent (terminal :1772-1773 -> pos/sale route
        // :145-146 -> create-sale buildPaymentRows). Every split sale therefore recorded its
        // tenders TWICE.
        //
        // Proven on live data before removal — sale 1296dff9-0935-4234-9f00-086fadce133c:
        //   total_amount 18.00, split_cash 10.00, split_card 8.00
        //   4 payment rows: card=8 | cash=10 | card=8 | cash=10  ->  recorded 36.00, drift -18.00
        //
        // Nothing is lost by removing it (RULE 0): the tender lines are still written, once, by the
        // rail — and as of §2.2 that write is FATAL, so a split that cannot be recorded now fails
        // the sale outright instead of raising a toast after the receipt has already printed. That
        // is a strictly stronger guarantee than the moneyMoveFailures warning this replaces.
        //
        // /api/pos/sale-payments is NOT removed — it remains for out-of-band tender corrections.

        if (after.bill_id) await bills.load(); // off the list of unpaid bills before this sale leaves the device

        if (moneyMoveFailures.length) {
          console.error('[POS money-move] failed:', moneyMoveFailures);
          moneyMoveFailures.forEach(msg => showToast(msg, 'error'));
        }
        // Commission (non-blocking)
        if (capturedServedBy && capturedBusinessId) {
          terminalActions.loadCommissionRules(capturedBusinessId).then(r => r.json()).then(async data => {
            const rules = data.rules ?? [];
            const activeRule = rules[0];
            if (!activeRule) return;
            const saleCents = Math.round(capturedTotal * 100);
            if (saleCents < (activeRule.min_sale_cents ?? 0)) return;
            const commissionCents = Math.round(saleCents * (activeRule.rate / 100));
            await terminalActions.recordCommission({ business_id: capturedBusinessId, sale_id: d.sale.id, pos_user_name: capturedServedBy, rule_id: activeRule.id, sale_total_cents: saleCents, commission_rate: activeRule.rate, commission_cents: commissionCents }).catch(() => null);
          }).catch(() => null);
        }
        // INVENTORY-DECREMENT-FIX-1 — this block used to fire a second, unawaited client-side
        // decrement_outlet_inventory RPC against the exact same pos_outlet_inventory.items_on_hand
        // row that the server already decrements (awaited, via adjustOutletStock) as part of the
        // reliable /api/pos/sale completion path. Every track_stock line item sold at the terminal
        // was silently double-decremented. Removed — the server-side decrement in pos/sale/route.ts
        // is the single source of truth; nothing here needs to re-touch stock after the sale response
        // already confirmed it.
        if (noConnection) throw new Error('connection lost after the sale was saved');
  }
  afterSaveRef.current = afterSave;

  const registerIsOpen = !!registerSession;

  /* ── Session gate — must open register before using terminal ─── */
  // M34 — instead of the till, not on top of it: closing the register takes the till off the screen, and the page to read has to stay.
  // The two bars send what this till keeps; they stay, so the closing goes out too.
  if (closingDay) return <><UnsavedSalesBar sales={unsavedRef.current} businessId={businessId} /><RegisterBar register={registerRef.current} /><CloseDay register={closingDay} businessId={businessId} staff={{ id: posUserId, name: servedBy || null }} items={products} outbox={registerRef.current!}
    onTables={() => { setClosingDay(null); if (bills.on) bills.setSheet({ view: 'list' }); }} onLeave={() => setClosingDay(null)}
    onClosed={kept => { setClosingFloat(''); if (kept) setRegisterSession(registerRef.current!.now<RegisterSession>(registerSession)); else void loadRegister(); }} /></>;

  if (!registerLoading && !registerIsOpen) {
    return (
      <div style={{ height: '100%', background: 'var(--bg-base)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, position: 'relative', overflow: 'hidden' }}>
        {/* TILL-FIX-1 P3 — a sale not saved yet is shown with the register closed too. */}
        <div data-added="till-fix-1" style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 60 }}><TillTypeAsk /><TillOffline /><UnsavedSalesBar sales={unsavedRef.current} businessId={businessId} /><RegisterBar register={registerRef.current} /><TillHardwareBar hw={hw} /></div>
        <div style={{ position: 'absolute', ...BAKED_GLOWS.terminalTeal, top: '-100px', left: '-100px', borderRadius: '50%', animation: 'pos-orb-breathe 4s ease-in-out infinite', pointerEvents: 'none' }} />
        <div style={{ background: 'var(--pos-elevated,#162030)', backdropFilter: 'blur(20px)', border: '1px solid rgba(20,184,166,0.2)', borderRadius: 24, padding: '40px 32px', maxWidth: 420, width: '100%', textAlign: 'center', boxShadow: '0 24px 64px rgba(0,0,0,0.6)', animation: 'pos-scale-in 0.4s var(--pos-ease,cubic-bezier(0.16,1,0.3,1))' }}>
          <svg width={36} height={36} viewBox="0 0 32 32" fill="none" style={{ margin: '0 auto 12px' }}>
            <path d="M16 2L28 9v14L16 30 4 23V9z" fill="rgba(0,106,255,0.10)" stroke="var(--violet)" strokeWidth="1.5"/>
            <path d="M16 8l7 4v8l-7 4-7-4V12z" fill="rgba(0,106,255,0.15)" stroke="var(--violet)" strokeWidth="1"/>
            <circle cx="16" cy="16" r="2.5" fill="var(--violet)"/>
          </svg>
          <p style={{ fontFamily: "'Instrument Serif',Georgia,serif", fontStyle: 'italic', fontSize: 26, color: 'var(--violet)', marginBottom: 6, lineHeight: 1 }}>AriaPOS</p>
          <p style={{ fontSize: 13, color: 'var(--pos-text-secondary,#7A9BB5)', marginBottom: 32 }}>{businessName}</p>
          <p style={{ fontSize: 20, fontWeight: 700, color: 'var(--pos-text-primary,#E8F4F8)', marginBottom: 6, fontFamily: "'Manrope',sans-serif" }}>Register is closed</p>
          <p style={{ fontSize: 13, color: 'var(--pos-text-secondary,#7A9BB5)', marginBottom: 28 }}>Enter your opening float to start trading.</p>
          <div style={{ marginBottom: 20 }}>
            <p style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--pos-text-tertiary,#3D5A73)', marginBottom: 10, fontFamily: "'Manrope',sans-serif" }}>Opening Float</p>
            <div style={{ display: 'flex', alignItems: 'center', border: '1px solid var(--pos-border-default,#243347)', borderRadius: 12, background: 'var(--bg-surface)', overflow: 'hidden' }}>
              <span style={{ padding: '14px 12px 14px 16px', fontFamily: "'JetBrains Mono',monospace", color: 'var(--pos-text-tertiary,#3D5A73)', fontSize: 14 }}>A$</span>
              <input
                type="number" min="0" step="0.01"
                value={openingFloat}
                onChange={e => setOpeningFloat(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') openRegister(); }}
                style={{ flex: 1, background: 'transparent', outline: 'none', fontFamily: "'JetBrains Mono',monospace", fontSize: 24, fontWeight: 700, color: 'var(--pos-text-primary,#E8F4F8)', padding: '10px 16px 10px 0' }}
                autoFocus
              />
            </div>
            {registerError && <p style={{ marginTop: 8, fontSize: 12, color: 'var(--destructive)', background: 'var(--destructive-bg)', border: '1px solid rgba(255,22,0,0.12)', borderRadius: 8, padding: '8px 12px' }}>{registerError}</p>}
          </div>
          <button onClick={openRegister} disabled={openingRegister}
            style={{ width: '100%', height: 52, borderRadius: 14, border: 'none', background: 'var(--violet)', boxShadow: '0 4px 0 rgba(124,58,237,0.4),0 6px 20px rgba(139,92,246,0.33)', color: '#fff', fontFamily: "'Manrope',sans-serif", fontWeight: 700, fontSize: 15, cursor: openingRegister ? 'not-allowed' : 'pointer', opacity: openingRegister ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            {openingRegister ? 'Opening…' : 'Open Register'}
          </button>
        </div>
      </div>
    );
  }

  /* ══════════════════════════════════════════════════════════════
     RENDER
  ══════════════════════════════════════════════════════════════ */
  /* ── Quick helpers for checkout overlay ────────────────────────── */
  const loyaltyPoints = Math.floor(total);

  return (
    <div className="flex flex-col overflow-hidden" style={{ height: '100dvh', background: 'var(--terminal-bg-canvas)', position: 'relative' }}>
      <ToastContainer />
      <TillTypeAsk />
      <TillOffline />
      <UnsavedSalesBar sales={unsavedRef.current} businessId={businessId} /><RegisterBar register={registerRef.current} /><TillHardwareBar hw={hw} />
      <TillStrip businessId={businessId} />
      <POSAriaInsight page="terminal" businessId={businessId} />
      {showCafeSetup && (
        <CafeSetupModal
          businessName={businessName}
          onComplete={() => { setShowCafeSetup(false); window.location.reload(); }}
          onSkip={() => setShowCafeSetup(false)}
        />
      )}
      {/* Cafe modifier modal — Sprint A, cafe-only, additive */}
      {modifierModalProduct && foodVenue && (
        <ModifierModal
          product={modifierModalProduct}
          onClose={() => setModifierModalProduct(null)}
          onConfirm={(item: ConfiguredCartItem) => {
            setModifierModalProduct(null)
            addConfiguredItemToCart(item)
          }}
        />
      )}
      {/* Customer capture modal — Sprint D, cafe-only */}
      {showCustomerCapture && foodVenue && (
        <CustomerCaptureModal
          orderType={orderType}
          onConfirm={details => { setCustomerDetails(details); setShowCustomerCapture(false) }}
          onSkip={() => setShowCustomerCapture(false)}
          onClose={() => setShowCustomerCapture(false)}
        />
      )}
      {/* Floor plan — Sprint D, cafe dine-in */}
      {showFloorPlan && foodVenue && (
        <div onClick={() => setShowFloorPlan(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 299, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(4px)', display: 'flex', flexDirection: 'column' }}>
          <div onClick={e => e.stopPropagation()}
            style={{ background: '#090e0b', border: '1px solid rgba(0,106,255,0.12)', borderRadius: '0 0 16px 16px', maxHeight: '80vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid rgba(0,106,255,0.10)' }}>
              <span style={{ color: 'var(--violet)', fontWeight: 700, fontSize: 14, fontFamily: "'Fraunces',serif" }}>Floor Plan — Select Table</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setFloorPlanEditMode(v => !v)}
                  style={{ fontSize: 11, padding: '3px 10px', borderRadius: 6, border: "1px solid " + (floorPlanEditMode ? 'rgba(127,184,151,0.4)' : 'rgba(255,255,255,0.1)'), background: floorPlanEditMode ? 'var(--violet-dim)' : 'transparent', color: floorPlanEditMode ? 'var(--violet)' : 'rgba(255,255,255,0.4)', cursor: 'pointer', fontFamily: 'inherit' }}>
                  {floorPlanEditMode ? '✓ Done editing' : '⚙ Edit layout'}
                </button>
                <button onClick={() => setShowFloorPlan(false)} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', fontSize: 20 }}>×</button>
              </div>
            </div>
            <FloorPlan
              businessId={businessId ?? ''}
              editMode={floorPlanEditMode}
              onTableSelect={table => {
                // A table that is already seated can order again (coffee after lunch); that tap did nothing.
                if (table.status !== 'cleaning') {
                  const open = bills.billForTable(table.id);
                  if (open && !cart.length) { setShowFloorPlan(false); bills.setSheet({ view: 'bill', id: open.id }); return }
                  setOrderType('dine_in')
                  setSelectedTable({ id: table.id, name: table.name })
                  setShowFloorPlan(false)
                }
              }}
            />
          </div>
        </div>
      )}
      {/* Sandwich/food builder — Sprint C, cafe-only, additive */}
      {sandwichBuilderProduct && foodVenue && (
        <SandwichBuilder
          product={sandwichBuilderProduct}
          onClose={() => setSandwichBuilderProduct(null)}
          onConfirm={(item: ConfiguredCartItem) => {
            setSandwichBuilderProduct(null)
            addConfiguredItemToCart(item)
          }}
        />
      )}
      {/* Expiry tracking prompt — slides up from bottom */}
      {expiryPrompt && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 300, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: '0 0 32px' }}>
          <div style={{ background: 'var(--pos-elevated,#162030)', borderRadius: 20, padding: 24, width: '100%', maxWidth: 400, border: '1px solid rgba(20,184,166,0.2)', boxShadow: '0 -24px 64px rgba(0,0,0,0.5)' }}>
            {expiryPrompt.mode === 'confirm_existing' && expiryPrompt.existing_batch && (
              <>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#f97316', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>⏰ Expiry Tracked</div>
                <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 6px' }}>{expiryPrompt.product_name}</p>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px' }}>
                  Selling from batch expiring{' '}
                  <strong style={{ color: new Date(expiryPrompt.existing_batch.expiry_date).getTime() < Date.now() + 7*86400000 ? '#ef4444' : '#f97316' }}>
                    {new Date(expiryPrompt.existing_batch.expiry_date).toLocaleDateString('en-AU')}
                  </strong>
                  {' '}· {expiryPrompt.existing_batch.quantity_remaining} units remaining
                </p>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button onClick={async () => {
                    // SECURITY-CRITICAL-2 item 2 — this was fire-and-forget with a network-error-only
                    // catch (an HTTP error response was swallowed identically to a dropped call), the
                    // client-side half of the same fragile pattern INVENTORY-DECREMENT-FIX-1 removed
                    // for pos_outlet_inventory. The server route now does a reliable atomic decrement
                    // (decrement_numeric RPC); this call is awaited and a failure surfaces a
                    // persistent error toast instead of leaving quantity_remaining silently stale.
                    const batchId = expiryPrompt.existing_batch!.id
                    const productName = expiryPrompt.product_name
                    setExpiryPrompt(null)
                    try {
                      const r = await terminalActions.decrementBatch(batchId, { qty: 1 })
                      if (!r.ok) {
                        console.error('[batch-decrement] failed:', r.status)
                        showToast(`Batch quantity was NOT updated for ${productName} — correct it manually in Inventory > Batches.`, 'error')
                      }
                    } catch (e) {
                      console.error('[batch-decrement] failed:', e)
                      showToast(`Batch quantity was NOT updated for ${productName} — correct it manually in Inventory > Batches.`, 'error')
                    }
                  }} style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: 'none', background: 'var(--success,#65B179)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>✓ Confirmed</button>
                  <button onClick={() => setExpiryPrompt(null)} style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>Skip</button>
                </div>
              </>
            )}
            {expiryPrompt.mode === 'ask_new' && (
              <>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>Add Expiry Date?</div>
                <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 6px' }}>{expiryPrompt.product_name}</p>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 14px' }}>No expiry date on file. Add one so Aria can track this stock?</p>
                <input type="date" value={expiryPrompt.pending_date} min={new Date().toISOString().split('T')[0]}
                  onChange={e => setExpiryPrompt(p => p ? { ...p, pending_date: e.target.value } : p)}
                  style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--divider)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', marginBottom: 14, boxSizing: 'border-box' }} />
                <div style={{ display: 'flex', gap: 10 }}>
                  <button disabled={!expiryPrompt.pending_date} onClick={() => { if (expiryPrompt.pending_date) setExpiryPrompt(p => p ? { ...p, mode: 'ask_track' } : p) }}
                    style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: 'none', background: expiryPrompt.pending_date ? 'var(--success,#65B179)' : 'var(--bg-elevated)', color: expiryPrompt.pending_date ? '#fff' : 'var(--text-tertiary)', fontSize: 13, fontWeight: 700, cursor: expiryPrompt.pending_date ? 'pointer' : 'not-allowed', fontFamily: 'inherit' }}>Add Date</button>
                  <button onClick={() => setExpiryPrompt(null)} style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>Skip</button>
                </div>
              </>
            )}
            {expiryPrompt.mode === 'ask_track' && (
              <>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--violet)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>Track in System?</div>
                <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 6px' }}>{expiryPrompt.product_name}</p>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px' }}>
                  Add <strong style={{ color: 'var(--text-primary)' }}>{new Date(expiryPrompt.pending_date).toLocaleDateString('en-AU')}</strong> to the system and let Aria monitor expiry for this product?
                </p>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button onClick={async () => {
                    try {
                      await terminalActions.addProductBatch({ business_id: businessId, product_id: expiryPrompt.product_id, expiry_date: expiryPrompt.pending_date, quantity_received: 1, quantity_remaining: 0, expiry_tracked: true, source: 'pos_sale' })
                    } catch (e) { console.error('[non-fatal]', e) }
                    setExpiryPrompt(null)
                  }} style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Yes, Track It</button>
                  <button onClick={() => setExpiryPrompt(null)} style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>No Thanks</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Training mode amber banner — additive */}
      {trainingMode && (
        <>
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 200, background: 'rgba(245,158,11,0.95)', color: '#000', fontSize: 13, fontWeight: 800, textAlign: 'center', padding: '6px 0', letterSpacing: '0.04em', backdropFilter: 'blur(4px)' }}>
            🎓 TRAINING MODE — sales not recorded
            <button onClick={toggleTrainingMode} style={{ marginLeft: 16, padding: '2px 10px', borderRadius: 6, border: 'none', background: 'rgba(0,0,0,0.2)', color: '#000', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Turn off</button>
          </div>
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(245,158,11,0.03)', pointerEvents: 'none', zIndex: 1 }} />
        </>
      )}

      {/* Keyboard shortcuts modal — additive */}
      {showShortcutsModal && (
        <div onClick={() => setShowShortcutsModal(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--bg-ghost)', borderRadius: 16, padding: '24px 28px', maxWidth: 400, width: '90vw', boxShadow: 'var(--shadow-lg)', fontFamily: "'Manrope',sans-serif" }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
              <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>Keyboard Shortcuts</h3>
              <button onClick={() => setShowShortcutsModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-tertiary)', fontSize: 18, cursor: 'pointer', lineHeight: 1 }}>×</button>
            </div>
            {[
              ['⌘/', 'Open this shortcut list'],
              ['⌘F', 'Focus product search'],
              ['⌘P', 'View parked sales'],
              ['⌘K', 'Open Aria chat'],
              ['Esc', 'Close modal / panel'],
            ].map(([key, desc]) => (
              <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 0', borderBottom: '1px solid var(--divider)' }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{desc}</span>
                <kbd style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: 5, padding: '2px 8px', fontSize: 11, fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-primary)', fontWeight: 600 }}>{key}</kbd>
              </div>
            ))}
          </div>
        </div>
      )}
      {/* Aurora canvas background — v3 redesign */}
      <AuroraCanvas />
      {/* LivePulseRail removed — saves 38px, data shown in topbar stats instead */}
      {/* Animated dot grid removed from terminal v4 — only static aurora */}
      <CursorGlow />
      <FlyToCart ref={flyRef} />

      {/* ══ CHECKOUT OVERLAY ════════════════════════════════════════ */}
      {terminalView === 'checkout' && (
        <div data-pos="checkout" style={{ position: 'absolute', inset: 0, zIndex: 50, display: 'flex', fontFamily: "'Manrope',sans-serif", background: 'var(--bg-base)', backdropFilter: 'blur(20px)' }}>
          {/* Left: Summary */}
          <div style={{ width: 300, display: 'flex', flexDirection: 'column', background: 'var(--bg-surface)', borderRight: '1px solid var(--violet-dim)' }}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--violet-dim)', display: 'flex', alignItems: 'center', gap: 10 }}>
              <button onClick={() => setTerminalView('pos')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontFamily: 'inherit', padding: 0 }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg> Back
              </button>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', flex: 1, textAlign: 'right' }}>Summary</span>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {cart.map(item => {
                const cn = (item.product.pos_categories?.name ?? 'other').toLowerCase();
                const cMeta: Record<string, { a: string; b: string }> = { beer: { a:'#F59E0B', b:'#92400E' }, 'beer & cider': { a:'#F59E0B', b:'#92400E' }, wine: { a:'#9333EA', b:'#4C1D95' }, spirits: { a:'var(--violet)', b:'var(--violet)' }, coffee: { a:'#A16207', b:'#451A03' }, food: { a:'var(--destructive)', b:'#7F1D1D' }, snacks: { a:'#F97316', b:'#7C2D12' }, other: { a:'#6366F1', b:'#312E81' } };
                const m = cMeta[cn] ?? cMeta.other;
                const initials = item.product.name.split(' ').map((w: string) => w[0]).join('').slice(0,2).toUpperCase();
                return (
                  <div key={cartKey(item)} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 8, background: 'var(--bg-ghost)' }}>
                    <div style={{ width: 28, height: 28, borderRadius: 7, background: "linear-gradient(135deg," + (m.a) + "33," + (m.b) + "66)", border: "1px solid " + (m.a) + "44", display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, fontWeight: 800, color: m.a, fontFamily: "'JetBrains Mono',monospace", flexShrink: 0 }}>{initials}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label ?? item.product.name}</div>
                      <div style={{ fontSize: 9, color: 'var(--text-tertiary)', fontFamily: "'JetBrains Mono',monospace" }}>×{item.qty}</div>
                    </div>
                    <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>A${(item.unitPrice * item.qty).toFixed(2)}</span>
                  </div>
                );
              })}
            </div>
            <div style={{ padding: '12px 18px', borderTop: '1px solid var(--violet-dim)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>Loyalty earned</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'var(--violet-dim)', border: '1px solid var(--border-default)', borderRadius: 20, padding: '3px 10px' }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--violet)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                  <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 11, fontWeight: 800, color: 'var(--violet)' }}>{loyaltyPoints}</span>
                  <span style={{ fontSize: 9, color: 'var(--text-tertiary)', fontWeight: 600 }}>PTS</span>
                </div>
              </div>
              {dayExtra.map(l => <div key={l.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '4px 0', fontSize: 13, color: 'var(--text-primary)' }}><span>{l.name}</span><span>A${l.amount.toFixed(2)}</span></div>)}
              {surchargeAmt > 0 && (
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'baseline', padding:'4px 0', borderTop:'1px solid rgba(255,255,255,0.06)', marginTop:2 }}>
                  <span style={{ fontSize:12, color:'var(--text-secondary)' }}>Surcharge ({surchargeRules.find(r => r.is_active)?.amount_type === 'percent' ? `${surchargeRules.find(r => r.is_active)?.amount}%` : 'flat'})</span>
                  <span style={{ fontSize:13, fontWeight:600, color:'var(--text-secondary)', fontFamily:"'JetBrains Mono',monospace" }}>+A${surchargeAmt.toFixed(2)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Total</span>
                <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 24, fontWeight: 900, color: trainingMode ? '#F59E0B' : 'var(--text-primary)', letterSpacing: '-0.04em' }}>A${roundedTotal.toFixed(2)}{trainingMode ? ' (TRAINING)' : ''}</span>
              </div>
            </div>
          </div>

          {/* Right: Payment */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Payment method tabs */}
            <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--violet-dim)', display: 'flex', gap: 8 }}>
              {([
                { id: 'card'           as const, label: 'Card',        icon: '💳', color: 'var(--violet)', show: true },
                { id: 'cash'           as const, label: 'Cash',        icon: '💵', color: 'var(--success)', show: true },
                { id: 'split'          as const, label: 'Split',       icon: '✂️', color: '#F59E0B', show: true },
                { id: 'gift_card'      as const, label: posSettings?.till?.deposits ? 'Gift card, deposit' : 'Gift Card',   icon: '🎁', color: 'var(--violet)', show: true },
                { id: 'direct_deposit' as const, label: 'Direct Dep.', icon: '🏦', color: '#F59E0B', show: true },
                { id: 'preload'        as const, label: 'Store Credit', icon: '🏷️', color: '#0EA5E9', show: !!(customer && (customer.preload_balance ?? 0) > 0) },
                { id: 'account'        as const, label: 'On account', icon: '🧾', color: 'var(--success)', show: !!house.account },
              ].filter(m => m.show)).map(m => (
                <button key={m.id} onClick={() => setPayMethod(m.id)}
                  style={{ flex: 1, height: 60, borderRadius: 12, border: "1.5px solid " + (payMethod === m.id ? m.color + '55' : 'var(--violet-dim)'), background: payMethod === m.id ? (m.color) + "12" : 'var(--bg-ghost)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, cursor: 'pointer', transition: 'all 200ms', transform: payMethod === m.id ? 'translateY(-2px)' : 'none', boxShadow: payMethod === m.id ? "0 6px 20px " + (m.color) + "33" : 'none' }}>
                  <span style={{ fontSize: 18 }}>{m.icon}</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: payMethod === m.id ? m.color : 'var(--text-tertiary)', fontFamily: 'inherit' }}>{m.label}</span>
                </button>
              ))}
            </div>

            {/* Payment UI */}
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'auto', padding: 24 }}>
              {payMethod === 'card' && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 }}>
                  <TipPicker tips={tips} total={roundedTotal} cash={false} />
                  {/* 3D EFTPOS terminal */}
                  <div style={{ width: 220, background: 'linear-gradient(160deg,rgba(17,22,40,0.97),rgba(6,9,22,0.99))', border: '1px solid rgba(0,106,255,0.10)', borderRadius: 24, padding: 20, boxShadow: '0 22px 64px rgba(0,0,0,0.65), 0 0 50px rgba(0,106,255,0.08), inset 0 1px 0 rgba(0,106,255,0.06)', transform: 'perspective(600px) rotateX(6deg)' }}>
                    {/* Screen */}
                    <div style={{ background: '#050A14', borderRadius: 14, padding: '20px 16px', border: '1px solid rgba(0,106,255,0.08)', marginBottom: 14, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, position: 'relative', overflow: 'hidden' }}>
                      <div style={{ position: 'absolute', inset: 0, background: 'repeating-linear-gradient(0deg,transparent,transparent 2px,rgba(0,106,255,0.008) 2px,rgba(0,106,255,0.008) 4px)', borderRadius: 14, pointerEvents: 'none' }} />
                      {/* NFC rings */}
                      <div style={{ position: 'relative', width: 80, height: 80, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {[0, 1, 2].map(i => (
                          <div key={i} style={{ position: 'absolute', width: 48 + i * 20, height: 48 + i * 20, borderRadius: '50%', border: "1.5px solid rgba(0,229,255," + (0.6 - i * 0.18) + ")", animation: "nfc-pulse 2s ease-in-out infinite", animationDelay: (i * 0.4) + "s" }} />
                        ))}
                        <div style={{ width: 38, height: 38, borderRadius: '50%', border: '2px solid rgba(0,106,255,0.7)', background: 'rgba(0,106,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', zIndex: 1 }}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--violet)" strokeWidth="1.5" strokeLinecap="round"><path d="M6 8.32a7.43 7.43 0 0 0 0 7.36"/><path d="M9.46 6.21a11.76 11.76 0 0 0 0 11.58"/><path d="M12.91 4.1a15.91 15.91 0 0 1 0 15.8"/></svg>
                        </div>
                      </div>
                      <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 32, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.04em' }}>A${due.toFixed(2)}</div>
                      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--violet)', letterSpacing: '0.08em' }}>ON YOUR CARD MACHINE</div>
                      {/* Indicator dots */}
                      <div style={{ display: 'flex', gap: 5 }}>
                        {[0, 1, 2].map(i => <div key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: i === 1 ? 'var(--violet)' : 'rgba(0,106,255,0.15)', boxShadow: i === 1 ? '0 0 6px #006AFF' : 'none' }} />)}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: 13, lineHeight: 1.5, maxWidth: 300, color: 'var(--text-secondary)', textAlign: 'center' }}>Enter this amount on your card machine and take the payment there. This till does not charge the card. When it has gone through, confirm it here.</div>
                  {/* Confirm Payment */}
                  <button onClick={() => { processSale(); }} disabled={processing}
                    style={{ height: 52, padding: '0 36px', borderRadius: 14, border: 'none', background: '#006AFF', color: '#FFFFFF', fontFamily: 'inherit', fontSize: 14, fontWeight: 900, cursor: processing ? 'not-allowed' : 'pointer', boxShadow: '0 2px 8px rgba(0,106,255,0.35)', transition: 'all 200ms', opacity: processing ? 0.6 : 1, display: 'flex', alignItems: 'center', gap: 8 }}>
                    {processing ? 'Processing…' : trainingMode ? `Complete (Training) · A$${roundedTotal.toFixed(2)}` : `Confirm Payment · A$${due.toFixed(2)}`}
                  </button>
                </div>
              )}

              {payMethod === 'cash' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: 280 }}>
                  <TipPicker tips={tips} total={roundedTotal} cash />
                  <div style={{ display: 'flex', gap: 6 }}>
                    {[...new Set([due, Math.ceil(due/5)*5, Math.ceil(due/10)*10, 50, 100].filter(a=>a>=due))].slice(0,4).map(a => (
                      <button key={a} onClick={() => setCashTendered(a.toFixed(2))} aria-label={'Tender A$' + a.toFixed(0)} style={{ flex: 1, height: 44, borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--bg-ghost)', color: 'var(--text-primary)', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: "'JetBrains Mono',monospace" }}>A${a.toFixed(0)}</button>
                    ))}
                  </div>
                  <div style={{ background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(0,106,255,0.10)', borderRadius: 12, padding: '10px 14px', textAlign: 'right' }}>
                    <div style={{ fontSize: 9, color: 'var(--text-tertiary)', marginBottom: 4, letterSpacing: '0.06em' }}>CASH TENDERED</div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                      <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 13, color: 'var(--text-tertiary)' }}>A$</span>
                      <input type="number" value={cashTendered} onChange={e => setCashTendered(e.target.value)}
                        placeholder="0.00" autoFocus
                        style={{ background: 'none', border: 'none', outline: 'none', fontFamily: "'JetBrains Mono',monospace", fontSize: 32, fontWeight: 800, color: 'var(--text-primary)', width: '100%', textAlign: 'right' }} />
                    </div>
                  </div>
                  {tendered >= due && (
                    <div style={{ background: 'var(--success-bg)', border: '1px solid rgba(34,197,94,0.25)', borderRadius: 10, padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--success)' }}>Change due</span>
                      <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 22, fontWeight: 800, color: 'var(--success)' }}>A${change.toFixed(2)}</span>
                    </div>
                  )}
                  <button onClick={() => processSale()} disabled={processing || tendered < due}
                    style={{ height: 50, borderRadius: 12, border: 'none', background: 'var(--success)', color: '#FFFFFF', fontFamily: 'inherit', fontSize: 14, fontWeight: 900, cursor: (processing || tendered < due) ? 'not-allowed' : 'pointer', opacity: (processing || tendered < roundedTotal) ? 0.4 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: '0 2px 8px rgba(0,177,64,0.3)' }}>
                    {processing ? 'Processing…' : `Confirm Cash · A$${due.toFixed(2)}`}
                  </button>
                </div>
              )}

              {payMethod === 'split' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: 280, textAlign: 'center' }}>
                  <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Cash portion:</p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(0,106,255,0.10)', borderRadius: 12, padding: '8px 14px' }}>
                    <span style={{ fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-tertiary)' }}>A$</span>
                    <input type="number" value={splitCash} onChange={e => setSplitCash(e.target.value)} placeholder="0.00" autoFocus style={{ flex: 1, background: 'none', border: 'none', outline: 'none', fontFamily: "'JetBrains Mono',monospace", fontSize: 24, fontWeight: 800, color: 'var(--text-primary)' }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(0,229,255,0.04)', border: '1px solid rgba(0,106,255,0.08)', borderRadius: 10 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Card remainder</span>
                    <span style={{ fontFamily: "'JetBrains Mono',monospace", fontWeight: 700, color: 'var(--text-primary)' }}>A${splitCardAmt.toFixed(2)}</span>
                  </div>
                  <button onClick={() => processSale()} disabled={processing}
                    style={{ height: 50, borderRadius: 12, border: 'none', background: 'var(--violet)', color: '#FFFFFF', fontFamily: 'inherit', fontSize: 14, fontWeight: 900, cursor: processing ? 'not-allowed' : 'pointer', opacity: processing ? 0.4 : 1, boxShadow: '0 2px 8px rgba(0,106,255,0.3)' }}>
                    {processing ? 'Processing…' : 'Confirm Split Payment'}
                  </button>
                </div>
              )}

              {payMethod === 'gift_card' && (
                <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:16, width:300 }}>
                  {posSettings?.till?.deposits && <BookingDepositPick chosen={giftCardCode} onPick={(code, left) => { setGiftCardCode(code); setGiftCardBalance(left); setGiftCardError(''); }} />}
                  <div style={{ width:'100%' }}>
                    <div style={{ fontSize:11, fontWeight:700, color:'var(--text-secondary)', marginBottom:6, textTransform:'uppercase', letterSpacing:'0.06em' }}>Gift Card Code</div>
                    <div style={{ display:'flex', gap:8 }}>
                      <input
                        value={giftCardCode}
                        onChange={e => { setGiftCardCode(e.target.value.toUpperCase()); setGiftCardBalance(null); setGiftCardError(''); }}
                        onKeyDown={e => e.key === 'Enter' && checkGiftCard()}
                        placeholder="XXXX-XXXX or SC-XXXX"
                        style={{ flex:1, background:'var(--bg-surface)', border:'1px solid rgba(0,106,255,0.10)', borderRadius:10, padding:'10px 14px', fontSize:16, fontFamily:"'JetBrains Mono',monospace", color:'var(--text-primary)', outline:'none', letterSpacing:'0.1em' }}
                      />
                      <button onClick={checkGiftCard} disabled={!giftCardCode.trim() || giftCardChecking}
                        style={{ padding:'10px 16px', borderRadius:10, border:'none', background:'rgba(0,106,255,0.12)', color:'var(--violet)', fontSize:13, fontWeight:700, cursor:'pointer', fontFamily:'inherit', opacity:!giftCardCode.trim()?0.4:1 }}>
                        {giftCardChecking ? '…' : 'Check'}
                      </button>
                    </div>
                    {giftCardError && <p style={{ fontSize:12, color:'var(--destructive)', marginTop:6 }}>{giftCardError}</p>}
                  </div>
                  {giftCardBalance !== null && (
                    <div style={{ width:'100%', background:'var(--violet-dim)', border:'1px solid rgba(0,106,255,0.12)', borderRadius:12, padding:'14px 18px' }}>
                      <div style={{ fontSize:11, color:'var(--text-secondary)', marginBottom:4 }}>Available Balance</div>
                      <div style={{ fontFamily:"'JetBrains Mono',monospace", fontSize:28, fontWeight:800, color: giftCardBalance >= roundedTotal ? 'var(--success)' : 'var(--destructive)' }}>
                        A${giftCardBalance.toFixed(2)}
                      </div>
                      {giftCardBalance < roundedTotal && (
                        <p style={{ fontSize:12, color:'var(--destructive)', marginTop:6 }}>Insufficient — A${(roundedTotal - giftCardBalance).toFixed(2)} short</p>
                      )}
                      {giftCardBalance > roundedTotal && (
                        <p style={{ fontSize:12, color:'var(--text-secondary)', marginTop:4 }}>Left on it after this sale: A${(giftCardBalance - roundedTotal).toFixed(2)}</p>
                      )}
                    </div>
                  )}
                  {giftCardBalance !== null && giftCardBalance > 0 && giftCardBalance < roundedTotal && (
                    <GiftCardRest onCard={giftCardBalance} restCash={roundCash(roundedTotal - giftCardBalance)} restCard={roundedTotal - giftCardBalance} busy={processing}
                      onPay={rest => { giftRestRef.current = rest; processSale(); }} />
                  )}
                  <button
                    onClick={() => processSale()}
                    disabled={processing || giftCardBalance === null || giftCardBalance <= 0 || giftCardBalance < roundedTotal}
                    style={{ height:52, padding:'0 36px', borderRadius:14, border:'none', background:'linear-gradient(135deg,#8B5CF6,#6D28D9)', color:'#fff', fontFamily:'inherit', fontSize:14, fontWeight:900, cursor:(processing||giftCardBalance===null||giftCardBalance<=0)?'not-allowed':'pointer', boxShadow:'0 5px 0 rgba(109,40,217,0.5), 0 10px 30px rgba(0,106,255,0.18)', transition:'all 200ms', opacity:(processing||giftCardBalance===null||giftCardBalance<roundedTotal)?0.4:1 }}>
                    {processing ? 'Processing…' : `Pay with Gift Card · A$${roundedTotal.toFixed(2)}`}
                  </button>
                </div>
              )}

              {payMethod === 'preload' && (
                <div style={{ display:'flex', flexDirection:'column', gap:16, width:300, alignItems:'center' }}>
                  <div style={{ textAlign:'center' }}>
                    <div style={{ fontSize:12, color:'var(--text-secondary)', marginBottom:4 }}>Store Credit Balance</div>
                    <div style={{ fontFamily:"'JetBrains Mono',monospace", fontSize:40, fontWeight:900, color:'#0EA5E9', letterSpacing:'-0.04em' }}>
                      {'$' + (customer?.preload_balance ?? 0).toFixed(2)}
                    </div>
                    {(customer?.preload_balance ?? 0) < roundedTotal && (
                      <div style={{ fontSize:11, color:'#EF4444', marginTop:4, fontWeight:600 }}>
                        {'Insufficient — balance $' + (customer?.preload_balance ?? 0).toFixed(2) + ' < total $' + roundedTotal.toFixed(2)}
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize:12, color:'var(--text-secondary)', textAlign:'center' }}>
                    {'$' + Math.min(customer?.preload_balance ?? 0, roundedTotal).toFixed(2) + ' will be deducted from ' + (customer?.name ?? 'customer') + "'s store credit."}
                  </div>
                  <button
                    onClick={() => processSale()}
                    disabled={processing || !customer || (customer.preload_balance ?? 0) < roundedTotal}
                    style={{ height:52, padding:'0 36px', borderRadius:14, border:'none', background:'linear-gradient(135deg,#0EA5E9,#0284C7)', color:'#fff', fontFamily:'inherit', fontSize:14, fontWeight:900, cursor:(processing || !customer || (customer.preload_balance ?? 0) < roundedTotal)?'not-allowed':'pointer', boxShadow:'0 5px 0 rgba(2,132,199,0.5)', transition:'all 200ms', opacity:(processing || !customer || (customer.preload_balance ?? 0) < roundedTotal)?0.4:1 }}>
                    {processing ? 'Processing…' : 'Redeem Store Credit · A$' + roundedTotal.toFixed(2)}
                  </button>
                </div>
              )}
              {payMethod === 'account' && <HouseAccountPay house={house} total={roundedTotal} busy={processing} onPay={t => { accountTokenRef.current = t; processSale(); }} />}
              {payMethod === 'direct_deposit' && (
                <div style={{ display:'flex', flexDirection:'column', gap:16, width:300 }}>
                  <div style={{ fontSize:13, color:'var(--text-secondary)', textAlign:'center' }}>Record a direct deposit / bank transfer payment</div>
                  <div>
                    <div style={{ fontSize:11, fontWeight:700, color:'var(--text-secondary)', marginBottom:6, textTransform:'uppercase', letterSpacing:'0.06em' }}>Reference Number</div>
                    <input
                      value={directDepositRef}
                      onChange={e => setDirectDepositRef(e.target.value)}
                      placeholder="e.g. REF-20260506"
                      style={{ width:'100%', background:'var(--bg-surface)', border:'1px solid rgba(0,106,255,0.10)', borderRadius:10, padding:'10px 14px', fontSize:14, color:'var(--text-primary)', outline:'none', fontFamily:'inherit', boxSizing:'border-box' }}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize:11, fontWeight:700, color:'var(--text-secondary)', marginBottom:6, textTransform:'uppercase', letterSpacing:'0.06em' }}>Account Name (optional)</div>
                    <input
                      value={directDepositName}
                      onChange={e => setDirectDepositName(e.target.value)}
                      placeholder="e.g. John Smith"
                      style={{ width:'100%', background:'var(--bg-surface)', border:'1px solid rgba(0,106,255,0.10)', borderRadius:10, padding:'10px 14px', fontSize:14, color:'var(--text-primary)', outline:'none', fontFamily:'inherit', boxSizing:'border-box' }}
                    />
                  </div>
                  <button
                    onClick={() => processSale()}
                    disabled={processing}
                    style={{ height:52, padding:'0 36px', borderRadius:14, border:'none', background:'linear-gradient(135deg,#F59E0B,#D97706)', color:'#000', fontFamily:'inherit', fontSize:14, fontWeight:900, cursor:processing?'not-allowed':'pointer', boxShadow:'0 5px 0 rgba(217,119,6,0.5)', transition:'all 200ms', opacity:processing?0.6:1 }}>
                    {processing ? 'Processing…' : `Mark as Paid · A$${roundedTotal.toFixed(2)}`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══ CONFIRM OVERLAY ═════════════════════════════════════════ */}
      {showReceipt && terminalView === 'confirm' && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 50, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 20, fontFamily: "'Manrope',sans-serif", overflow: 'hidden' }}>
          {/* AnimatedBg rendered once at line ~1084 — not duplicated here */}
          <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 }}>
            {/* Green check with expanding rings */}
            <div style={{ position: 'relative', width: 120, height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {[0, 1, 2].map(i => (
                <div key={i} style={{ position: 'absolute', width: 76 + i * 24, height: 76 + i * 24, borderRadius: '50%', border: "1.5px solid rgba(34,197,94," + (0.55 - i * 0.15) + ")", animation: "paid-ring 1.6s " + (i * 0.3) + "s ease-out infinite" }} />
              ))}
              <div style={{ width: 80, height: 80, borderRadius: '50%', background: 'rgba(34,197,94,0.1)', border: '2px solid rgba(34,197,94,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 60px rgba(34,197,94,0.3)', animation: 'scale-in 0.5s cubic-bezier(0.16,1,0.3,1)', position: 'relative', zIndex: 1 }}>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--success)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              </div>
            </div>
            {/* Title */}
            <div style={{ textAlign: 'center', animation: 'fade-up 0.4s 0.1s cubic-bezier(0.16,1,0.3,1) both' }}>
              <div style={{ fontSize: 38, fontWeight: 900, color: showReceipt.is_training ? '#F59E0B' : 'var(--text-primary)', letterSpacing: '-0.04em', lineHeight: 1 }}>
                {showReceipt.is_training ? '🎓 Training sale' : 'Sale complete'}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 6 }}>
                {showReceipt.is_training
                  ? 'Not recorded · Training mode is on'
                  : `via ${showReceipt.payment_subtype && showReceipt.payment_method !== 'split' ? tenderLabel(showReceipt.payment_subtype).toLowerCase() : showReceipt.payment_method ?? 'card'} · R${(showReceipt.sale_number ?? String(showReceipt.id ?? '')).slice(-5).toUpperCase() || '—'}`}
              </div>
            </div>
            {/* Receipt card */}
            <div style={{ background: 'rgba(10,14,30,0.85)', border: '1px solid rgba(0,229,255,0.12)', borderRadius: 20, padding: '20px 28px', minWidth: 320, maxWidth: 380, backdropFilter: 'blur(24px)', animation: 'fade-up 0.4s 0.2s cubic-bezier(0.16,1,0.3,1) both', boxShadow: '0 20px 60px rgba(0,0,0,0.5), 0 0 30px rgba(0,106,255,0.06)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{(showReceipt.cartSnapshot ?? []).reduce((s: number, i: CartItem) => i.product.sku === DAY_SKU ? s : s + i.qty, 0)} items</span>
                <span style={{ fontSize: 12, fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-secondary)' }}>A${showReceipt.total_amount?.toFixed(2) ?? roundedTotal.toFixed(2)}</span>
              </div>
              <div style={{ height: 1, background: 'var(--violet-dim)', margin: '10px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Charged</span>
                <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 30, fontWeight: 900, color: 'var(--success)', letterSpacing: '-0.05em' }}>A${showReceipt.total_amount?.toFixed(2) ?? roundedTotal.toFixed(2)}</span>
              </div>
              <div style={{ height: 1, background: 'var(--violet-dim)', margin: '10px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>Points earned</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'var(--violet-dim)', border: '1px solid var(--border-default)', borderRadius: 20, padding: '3px 10px' }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--violet)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                  <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 11, fontWeight: 800, color: 'var(--violet)' }}>{loyaltyPoints}</span>
                  <span style={{ fontSize: 9, color: 'var(--text-tertiary)', fontWeight: 600 }}>PTS</span>
                </div>
              </div>
            </div>
            {/* Receipt modal — only when user clicks Print */}
            {showReceiptModal && showReceipt && (
              <Receipt
                sale={showReceipt}
                businessName={businessName}
                settings={posSettings}
                template={receiptTemplate}
                onClose={() => setShowReceiptModal(false)}
                watermark={trainingMode ? 'TRAINING' : undefined}
              />
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={async () => {
                  const used = await printReceiptWithTemplate(showReceipt, businessName ?? '', posSettings?.seller);
                  if (!used) setShowReceiptModal(true);
                }}
                title="Print via browser / receipt template"
                style={{ height: 40, padding: '0 20px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'rgba(220,240,255,0.7)', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 7 }}>
                🖨️ Print
              </button>
              <button
                onClick={async () => {
                  if (!showReceipt) return;
                  await hw.print(showReceipt);
                }}
                title="Print to USB thermal printer (Chrome/Edge)"
                style={{ height: 40, width: 40, borderRadius: 10, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'rgba(220,240,255,0.7)', fontFamily: 'inherit', fontSize: 16, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                ⚡
              </button>
              <button
                onClick={async () => {
                  // TILL-FIX-1 P4 — the sale clears the customer, so this read an empty customer every time.
                  const email: string | null = showReceipt?.customerSnapshot?.email ?? null;
                  if (!showReceipt || !email) {
                    alert(showReceipt?.customerSnapshot ? 'This customer has no email on file.' : 'No customer was attached to this sale.');
                    return;
                  }
                  if (showReceipt.is_training) { alert('Training sale: nothing is sent.'); return; }
                  if (String(showReceipt.id).startsWith('TEMP-')) { alert('This sale is still being saved. Try again in a moment.'); return; }
                  try {
                    const r = await terminalActions.emailReceipt({ sale_id: showReceipt.id, email });
                    if (!r.ok) { const d = await r.json().catch(() => ({})); alert('The receipt was not sent. ' + (d.error ?? '')); return; }
                    alert(`Receipt sent to ${email}`);
                  } catch { alert('Failed to send email'); }
                }}
                title="Email receipt to customer"
                style={{ height: 40, padding: '0 20px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'rgba(220,240,255,0.7)', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 7 }}
              >
                📧 Email
              </button>
            </div>
            {!showReceipt.is_training && <BuyerDetails sale={showReceipt} seller={posSettings?.seller} onSaved={name => setShowReceipt((p: any) => p ? { ...p, customer_name: name } : p)} />}
            {/* New Sale button */}
            <button onClick={() => { setShowReceipt(null); setTerminalView('pos'); setShowReceiptModal(false); if (window.innerWidth < 768) setMobileTab('products'); }}
              style={{ height: 52, padding: '0 40px', borderRadius: 14, border: 'none', background: '#006AFF', color: '#FFFFFF', fontFamily: 'inherit', fontSize: 14, fontWeight: 900, cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,106,255,0.35)', transition: 'all 220ms', display: 'flex', alignItems: 'center', gap: 8, animation: 'fade-up 0.4s 0.3s cubic-bezier(0.16,1,0.3,1) both' }}
              onMouseEnter={e => { const el = e.currentTarget; el.style.transform = 'translateY(-3px)'; el.style.boxShadow = '0 8px 0 rgba(0,150,200,0.5), 0 16px 40px rgba(0,229,255,0.4)'; }}
              onMouseLeave={e => { const el = e.currentTarget; el.style.transform = ''; el.style.boxShadow = '0 5px 0 rgba(0,150,200,0.5), 0 10px 30px rgba(0,229,255,0.3)'; }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              New Sale
            </button>
          </div>
        </div>
      )}

      {/* Mobile mode banner */}
      {showMobileBanner && (
        <div className="pos-mobile-banner fixed top-0 left-0 right-0 z-40 flex items-center justify-between px-4 py-3 flex-shrink-0"
          style={{ background: 'var(--violet)' }}>
          <div>
            <p className="text-white text-sm font-semibold leading-tight">Mobile device detected</p>
            <p className="text-xs" style={{ color: 'rgba(255,255,255,0.75)' }}>Switch to mobile mode for camera barcode scanning</p>
          </div>
          <div className="flex gap-2 ml-3 flex-shrink-0">
            <button onClick={() => setShowMobileBanner(false)}
              className="px-3 py-1.5 rounded-lg text-white/70 text-xs font-medium"
              style={{ background: 'rgba(255,255,255,0.15)' }}>
              Stay
            </button>
            <a href="/pos/mobile"
              className="px-3 py-1.5 rounded-lg text-xs font-bold"
              style={{ background: '#fff', color: 'var(--violet)' }}>
              Switch →
            </a>
          </div>
        </div>
      )}

{/* Low stock banner removed — visible in Dashboard instead */}

      {/* ── TOP BAR ───────────────────────────────────────────────── */}
      <div className="pos-term-topbar flex-shrink-0 flex items-center px-3 gap-2" style={{ minHeight: 46, background: 'var(--terminal-glass-3,rgba(11,20,16,0.85))', borderBottom: '1px solid var(--terminal-sage-rim,rgba(127,184,151,0.18))', backdropFilter: 'blur(20px) saturate(1.4)', WebkitBackdropFilter: 'blur(20px) saturate(1.4)', position: 'relative', zIndex: 2, flexWrap: 'wrap', paddingTop: 6, paddingBottom: 6 }}>
        {/* Hamburger — mobile only, opens sidebar */}
        <button className="sm:hidden flex-shrink-0" onClick={() => window.dispatchEvent(new CustomEvent('pos-open-sidebar'))}
          style={{ padding: '6px 8px', borderRadius: 8, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" strokeWidth="2" strokeLinecap="round">
            <line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>
          </svg>
        </button>
        <svg width="20" height="20" viewBox="0 0 32 32" fill="none" style={{ flexShrink: 0 }} className="hidden sm:block">
          <rect x="16" y="2" width="19" height="19" rx="3" transform="rotate(45 16 2)" stroke="var(--violet)" strokeWidth="1.8" fill="none"/>
          <circle cx="16" cy="16" r="3" fill="var(--violet)"/>
          <circle cx="16" cy="4.5" r="1.8" fill="var(--violet)" opacity="0.4"/>
          <circle cx="27.5" cy="16" r="1.8" fill="var(--violet)" opacity="0.4"/>
          <circle cx="16" cy="27.5" r="1.8" fill="var(--violet)" opacity="0.4"/>
          <circle cx="4.5" cy="16" r="1.8" fill="var(--violet)" opacity="0.4"/>
        </svg>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>Point of Sale</span>
        <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontWeight: 400 }} className="hidden sm:inline">{businessName}</span>
        <div style={{ flex: 1 }} />
        {/* Register quick actions — right side of top bar */}
        {/* FIX-ROUND-3B — `pos-term-actions`: on a phone this row wraps under the title instead of clipping "Close reg." */}
        <div className="pos-term-actions flex gap-1 items-center overflow-x-auto" style={{ flexShrink: 0, flexWrap: 'nowrap', maxWidth: '60%', scrollbarWidth: 'none' }}>
          <TabsButton bills={bills} />
          {!registerLoading && parkedSales.length > 0 && (
            <button onClick={() => setShowParked(true)} className="px-3 py-1 rounded-md text-xs whitespace-nowrap flex-shrink-0" style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-default)', background: 'var(--bg-surface)' }}>
              Parked ({parkedSales.length})
            </button>
          )}
          {/* Online orders bell — Sprint J, cafe-only */}
          {pendingOnlineOrders.length > 0 && (
            <button onClick={() => setShowOnlineBell(v => !v)}
              className="px-3 py-1 rounded-md text-xs whitespace-nowrap flex-shrink-0"
              style={{ color: '#F59E0B', border: '1px solid rgba(245,158,11,0.4)', background: 'rgba(245,158,11,0.08)', position: 'relative' }}>
              🔔 {pendingOnlineOrders.length} online
            </button>
          )}
          {!registerLoading && cart.length > 0 && (
            <button onClick={() => { setShowSplitModal(true); setSplitSaleId(null) }} className="px-3 py-1 rounded-md text-xs whitespace-nowrap flex-shrink-0" style={{ color: 'var(--violet)', border: '1px solid var(--border-violet)', background: 'var(--violet-dim)' }}>
              ✂ Split Bill
            </button>
          )}
          {!registerLoading && (
            <button onClick={() => { if (!canVoid) { alert('Manager permission required to process refunds.'); return; } setShowRefundModal(true); }} className="px-3 py-1 rounded-md text-xs whitespace-nowrap flex-shrink-0" style={{ color: canVoid ? 'var(--text-secondary)' : '#6B7280', border: '1px solid var(--border-default)', background: 'var(--bg-surface)' }}>
              ⟳ Refund
            </button>
          )}
          {!registerLoading && registerIsOpen && (
            <button onClick={() => setShowCashierModal(true)} className="px-3 py-1 rounded-md text-xs whitespace-nowrap flex-shrink-0" style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-default)', background: 'var(--bg-surface)', maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {registerSession?.opened_by
                ? `👤 ${registerSession.opened_by.includes('-') && !registerSession.opened_by.includes('@')
                    ? 'Owner'
                    : registerSession.opened_by.includes('@')
                      ? registerSession.opened_by.split('@')[0]
                      : registerSession.opened_by}`
                : 'Switch cashier'}
            </button>
          )}
          {foodVenue && (
            <button onClick={() => setShowKdsTracker(v => !v)}
              className="px-3 py-1 rounded-md text-xs whitespace-nowrap flex-shrink-0"
              style={{ color: kdsReadyOrders.length > 0 ? 'var(--violet)' : 'var(--text-secondary)', border: kdsReadyOrders.length > 0 ? '1px solid rgba(127,184,151,0.4)' : '1px solid var(--border-default)', background: kdsReadyOrders.length > 0 ? 'var(--violet-dim)' : 'var(--bg-surface)' }}>
              🍳{kdsReadyOrders.length > 0 ? ` ${kdsReadyOrders.length} ready` : ' Kitchen'}
            </button>
          )}
          {!registerLoading && (
            <button onClick={toggleTrainingMode} className="px-3 py-1 rounded-md text-xs whitespace-nowrap flex-shrink-0" style={{ color: trainingMode ? '#F59E0B' : 'var(--text-secondary)', border: "1px solid " + (trainingMode ? 'rgba(245,158,11,0.4)' : '#2A2540'), background: trainingMode ? 'rgba(245,158,11,0.08)' : 'var(--bg-surface)' }}>
              {trainingMode ? '🎓 Training ON' : '🎓'}
            </button>
          )}
          {!registerLoading && (registerIsOpen
            ? <button onClick={() => setShowCloseModal(true)} className="px-3 py-1 rounded-md text-xs whitespace-nowrap flex-shrink-0" style={{ color: 'var(--destructive)', border: '1px solid rgba(255,22,0,0.18)', background: 'rgba(239,68,68,0.06)' }}>Close reg.</button>
            : <button onClick={() => setShowRegisterModal(true)} className="px-3 py-1 rounded-md text-xs whitespace-nowrap flex-shrink-0" style={{ color: 'var(--success)', border: '1px solid rgba(34,197,94,0.3)', background: 'rgba(34,197,94,0.06)' }}>Open reg.</button>
          )}
        </div>
      </div>

      {/* 2-column layout — products 60%, cart 40% */}
      <div className="pos-terminal-layout-root flex-1 min-h-0 flex overflow-hidden" style={{ position: 'relative', zIndex: 1 }}>

        {/* ── LEFT: Product browser ──────────────────────────────── */}
        <div className={`pos-products-panel relative flex flex-col overflow-hidden ${mobileTab !== 'products' ? 'hidden sm:flex' : 'flex'}`}
          style={{ flex: '1 1 0', minWidth: 0, width: '100%', borderRight: '1px solid var(--terminal-sage-rim,rgba(127,184,151,0.18))', background: 'var(--terminal-glass-2,rgba(20,33,26,0.72))', backdropFilter: 'blur(40px) saturate(1.4)', WebkitBackdropFilter: 'blur(40px) saturate(1.4)' }}>

          {/* EOD Markdown banner */}
          {eodMarkdown && cart.length > 0 && (
            <div style={{ background:'rgba(245,158,11,0.1)', borderBottom:'1px solid rgba(245,158,11,0.3)', padding:'8px 16px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12 }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:12, color:'#F59E0B', fontWeight:700 }}>
                ⏰ {eodMarkdown.name} — {eodMarkdown.discount_pct}% off active
              </div>
              <button
                onClick={() => {
                  setCart(c => c.map(i => ({
                    ...i,
                    // A markdown on one category took its discount off everything in the cart.
                    discount_percent: prices.alone(i) ? i.discount_percent : !eodMarkdown!.category_id || i.product.category_id === eodMarkdown!.category_id ? Math.max(i.discount_percent ?? 0, eodMarkdown!.discount_pct) : i.discount_percent,
                  })));
                }}
                style={{ padding:'4px 12px', borderRadius:7, border:'none', background:'#F59E0B', color:'#000', fontSize:11, fontWeight:800, cursor:'pointer', fontFamily:'inherit', whiteSpace:'nowrap' }}>
                Apply to cart
              </button>
            </div>
          )}

          {/* Quick panel slide-out */}
          {showQuickPanel && (
            <div ref={quickPanelRef} className="absolute inset-0 z-20 flex flex-col" style={{ background: 'var(--bg-elevated)', backdropFilter: 'blur(20px)', boxShadow: '4px 0 24px rgba(0,0,0,0.5)' }}>
              <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <div>
                  <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{businessName}</p>
                  <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{new Date().toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}</p>
                </div>
                <button onClick={() => setShowQuickPanel(false)} className="text-xl" style={{ color: 'var(--text-tertiary)' }}>×</button>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                {[
                  { icon: '🏠', label: 'Dashboard',        href: '/dashboard' },
                  { icon: '📦', label: 'Products',         href: '/pos/products' },
                  { icon: '👥', label: 'Customers',        href: '/pos/customers' },
                  { icon: '🎁', label: 'Gift Cards',       href: '/pos/gift-cards' },
                  { icon: '🏷️', label: 'Promotions',      href: '/pos/promotions' },
                  { icon: '📊', label: 'Reports',          href: '/pos/reports' },
                  { icon: '⏰', label: 'Timesheets',       href: '/dashboard/staff/timesheets' },
                  { icon: '💰', label: 'Cash Management',  href: '/pos/cash' },
                ].map(link => (
                  <a key={link.href} href={link.href}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors"
                    style={{ color: 'var(--text-secondary)' }}
                    onMouseEnter={e => { (e.currentTarget as HTMLAnchorElement).style.background = 'var(--bg-elevated)'; (e.currentTarget as HTMLAnchorElement).style.color = 'var(--text-primary)'; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLAnchorElement).style.background = ''; (e.currentTarget as HTMLAnchorElement).style.color = 'var(--text-secondary)'; }}>
                    <span className="text-base w-6 text-center">{link.icon}</span>
                    <span>{link.label}</span>
                  </a>
                ))}
                {/* Clock In / Out — Sprint M */}
                <div className="pt-2 mt-1" style={{ borderTop: '1px solid var(--divider)' }}>
                  <div className="flex gap-1 px-1">
                    {(['in', 'out'] as const).map(m => (
                      <button key={m} onClick={() => { setClockMode(m); setShowClockModal(true); setClockPin(''); setClockResult(null); }}
                        className="flex-1 py-2 rounded-lg text-xs font-medium transition-colors capitalize"
                        style={{ background: m === 'in' ? 'rgba(45,82,64,0.4)' : 'rgba(255,22,0,0.10)', color: m === 'in' ? 'var(--violet)' : '#fca5a5', border: "1px solid " + (m === 'in' ? 'rgba(45,82,64,0.5)' : 'rgba(255,22,0,0.18)') }}>
                        Clock {m}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  onClick={() => {
                    try {
                      localStorage.setItem('aria_display_state', JSON.stringify({
                        status: 'idle', business_name: businessName, timestamp: Date.now(),
                      }));
                    } catch (e) { console.warn('[non-fatal]', e) }
                    const w = window.open(
                      '/pos/display',
                      'AriaCustomerDisplay',
                      ['width=1280','height=800','menubar=no','toolbar=no','location=no','status=no','scrollbars=no','resizable=yes'].join(',')
                    );
                    if (w) w.focus();
                    setShowQuickPanel(false);
                  }}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors w-full text-left" style={{ color: 'var(--text-secondary)' }} onMouseEnter={e=>{(e.currentTarget as HTMLElement).style.background='var(--bg-hover)';}} onMouseLeave={e=>{(e.currentTarget as HTMLElement).style.background='';}}>
                  <span className="text-base w-6 text-center">📺</span>
                  <span>Customer Display ↗</span>
                </button>
                <button data-added="m66" onClick={() => { setShowQuickPanel(false); hw.askDrawer(); }}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors w-full text-left" style={{ color: 'var(--text-secondary)' }}>
                  <span className="text-base w-6 text-center">💵</span><span>Open drawer</span>
                </button>
                <button data-added="m66" onClick={() => { setShowQuickPanel(false); hw.printLast(); }}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors w-full text-left" style={{ color: 'var(--text-secondary)' }}>
                  <span className="text-base w-6 text-center">🧾</span><span>Print last receipt</span>
                </button>
              </div>
              {lowStockItems.length > 0 && (
                <div className="p-3" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                  <p className="text-[10px] uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-tertiary)' }}>Low stock</p>
                  {lowStockItems.slice(0, 3).map(p => (
                    <p key={p.id} className="text-xs py-0.5" style={{ color: '#F59E0B' }}>⚠ {p.name} ({p.stock_quantity} left)</p>
                  ))}
                </div>
              )}
              {registerIsOpen && (
                <div className="p-3" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                  <button onClick={() => { setShowCloseModal(true); setShowQuickPanel(false); }}
                    className="w-full py-2.5 rounded-xl text-sm font-medium"
                    style={{ background: 'var(--destructive-bg)', border: '1px solid rgba(255,22,0,0.12)', color: 'var(--destructive)' }}>
                    Close Register
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Search + menu button row */}
          <div className="px-3 py-1.5 flex gap-2" style={{ borderBottom: '1px solid rgba(0,106,255,0.06)' }}>
            <button onClick={() => setShowQuickPanel(v => !v)}
              className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-xl text-base"
              style={{ border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}>
              ≡
            </button>
            <div className="relative flex-1">
              <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5" />
              <input
                ref={searchRef}
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search or scan barcode…"
                className="w-full pl-9 pr-8 py-1.5 rounded-[10px] text-sm outline-none"
                style={{ background: 'rgba(0,229,255,0.04)', border: '1px solid var(--violet-dim)', color: 'var(--text-primary)', fontFamily: "'Manrope', sans-serif" }}
              />
              {search && (
                <button onClick={() => setSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-base leading-none"
                  style={{ color: 'var(--text-tertiary)' }}>
                  ×
                </button>
              )}
            </div>
          </div>

          {/* Category tabs */}
          <div className="px-3 py-1 overflow-x-auto" style={{ borderBottom: '1px solid var(--border-subtle)', scrollbarWidth: 'none' }}>
            <div className="flex gap-1.5 whitespace-nowrap">
              <button onClick={() => setActiveCategory(null)}
                className="text-xs font-semibold px-2.5 py-0.5 rounded-lg flex-shrink-0 transition-all"
                style={!activeCategory
                  ? { background: 'var(--violet-dim)', border: '1px solid rgba(0,106,255,0.15)', color: 'var(--violet)' }
                  : { background: 'var(--bg-surface)', border: '1px solid transparent', color: 'rgba(139,133,168,0.5)' }}>
                All
              </button>
              {categories.map(c => (
                <button key={c.name} onClick={() => setActiveCategory(activeCategory === c.name ? null : c.name)}
                  className="text-xs font-semibold px-2.5 py-0.5 rounded-lg flex-shrink-0 flex items-center gap-1.5 transition-all"
                  style={activeCategory === c.name
                    ? { background: 'var(--violet-dim)', border: '1px solid rgba(0,106,255,0.15)', color: 'var(--violet)' }
                    : { background: 'var(--bg-surface)', border: '1px solid transparent', color: 'rgba(139,133,168,0.5)' }}>
                  <span className="text-sm leading-none">{getCategoryEmoji(c.name)}</span>
                  <span>{c.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Quick sale row — + Item, + Note, 🔍, % Discount, + Customer, Global select */}
          {/* FIX-ROUND-3B — `pos-term-quickrow`: wraps on a phone so "+ Cust." is never clipped */}
          <div className="pos-term-quickrow px-3 py-1.5 flex gap-1.5 items-center" style={{ borderBottom: '1px solid var(--border-subtle, #1C1928)' }}>
            <button onClick={() => { setCustomItemForm(f => ({ ...f, isNote: false })); setShowCustomItem(true); }}
              title="Custom item"
              className="flex items-center justify-center gap-1 text-xs rounded-lg transition-colors whitespace-nowrap"
              style={{ padding: '5px 8px', border: '1px dashed var(--border-strong, #2A2540)', color: 'var(--text-tertiary)', flexShrink: 0 }}>
              + Item
            </button>
            <button onClick={() => { setCustomItemForm(f => ({ ...f, isNote: true, price: '0' })); setShowCustomItem(true); }}
              title="Add note to sale"
              className="flex items-center justify-center gap-1 text-xs rounded-lg transition-colors whitespace-nowrap"
              style={{ padding: '5px 8px', border: '1px dashed var(--border-strong, #2A2540)', color: 'var(--text-tertiary)', flexShrink: 0 }}>
              + Note
            </button>
            <button onClick={() => setPriceCheckMode(v => !v)}
              className="flex items-center justify-center text-xs rounded-lg transition-colors"
              style={{ padding: '5px 7px', flexShrink: 0,
                ...(priceCheckMode
                  ? { background: 'var(--violet-dim)', border: '1px solid var(--border-violet)', color: 'var(--violet)' }
                  : { border: '1px solid var(--border-strong, #2A2540)', color: 'var(--text-tertiary)' }) }}
              title="Price check mode">
              🔍
            </button>
            {/* Quick discount button — opens discount modal or sets 10% on selected item */}
            {/* Quick discount — cycles 0→5→10→15→20→0% on cart total */}
            <button
              onClick={() => {
                const steps = [0, 5, 10, 15, 20];
                const cur = steps.indexOf(Math.round(manualDiscountAmt / Math.max(subtotal, 0.01) * 100));
                const next = steps[(cur + 1) % steps.length];
                setManualDiscountAmt(subtotal * next / 100);
              }}
              className="flex items-center justify-center text-xs rounded-lg transition-colors whitespace-nowrap"
              style={{ padding: '5px 8px', flexShrink: 0,
                ...(manualDiscountAmt > 0
                  ? { background: 'var(--violet-dim)', border: '1px solid var(--border-violet)', color: 'var(--violet)' }
                  : { border: '1px solid var(--border-strong, #2A2540)', color: 'var(--text-tertiary)' }) }}
              title={manualDiscountAmt > 0 ? `Discount: ${(manualDiscountAmt / Math.max(subtotal, 0.01) * 100).toFixed(0)}% — click to change` : 'Apply quick discount'}>
              {manualDiscountAmt > 0 ? `${(manualDiscountAmt / Math.max(subtotal, 0.01) * 100).toFixed(0)}% off` : '% Disc'}
            </button>
            <AvailabilityButton products={products} onToggle={setSoldOut} />
            {/* Compact customer search — right in action bar */}
            <div className="relative" style={{ flexShrink: 0 }}>
              {customer ? (
                <div className="flex items-center gap-1 rounded-lg px-2 py-1" style={{ border: '1px solid rgba(0,106,255,0.25)', background: 'var(--violet-dim)', maxWidth: 90 }}>
                  <span className="text-xs truncate" style={{ color: 'var(--violet)', maxWidth: 60 }}>{customer.name.split(' ')[0]}</span>
                  <button onClick={() => { setCustomer(null); setCustomerSearch(''); }} style={{ color: 'rgba(0,106,255,0.5)', fontSize: 13, lineHeight: 1, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>×</button>
                </div>
              ) : (
                <>
                  <input value={customerSearch} onChange={e => setCustomerSearch(e.target.value)}
                    placeholder="+ Cust."
                    className="pos-term-cust text-xs rounded-lg px-2 py-1 outline-none"
                    style={{ border: '1px dashed var(--border-strong)', color: 'var(--text-secondary)', background: 'transparent', width: 62 }} />
                  {customerResults.length > 0 && (
                    <div className="absolute top-full mt-1 left-0 rounded-xl shadow-xl z-30 overflow-hidden w-48" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}>
                      {customerResults.map(c => (
                        <button key={c.id}
                          onMouseDown={e => {
                            e.preventDefault();
                            setCustomer(c);
                            setCustomerSearch('');
                            setCustomerResults([]);
                            if (c.id && businessId) {
                              setSuggestionLoading(true);
                              setDisplaySuggestion(null);
                              terminalActions.suggestForDisplay({ customer_id: c.id, cart_items: cart.map((i: any) => ({ name: i.name, price: i.price })) }).then(r => r.json()).then((d: any) => {
                                setDisplaySuggestion(d.suggestion ?? null);
                                setSuggestionLoading(false);
                              }).catch(() => setSuggestionLoading(false));
                            }
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-left" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium truncate" style={{ color: 'var(--text-primary)' }}>{c.name}</p>
                            <p className="text-[10px]" style={{ color: 'var(--text-tertiary)' }}>{c.phone ?? c.email ?? ''}</p>
                          </div>
                          <span className="text-[10px]" style={{ color: 'var(--violet)' }}>{c.loyalty_points}pts</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
            {/* Spacer */}
            <span style={{ flex: 1 }} />
            {/* Customise layout button */}
            <button
              onClick={() => setGridCustomising(v => !v)}
              title="Customise product layout"
              style={{ padding: '4px 8px', borderRadius: 7, fontSize: 11, fontWeight: 600, background: gridCustomising ? 'rgba(127,184,151,0.2)' : 'transparent', border: gridCustomising ? '1px solid rgba(127,184,151,0.3)' : '1px solid rgba(255,255,255,0.08)', color: gridCustomising ? '#7FB897' : 'var(--text-tertiary)', cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>
              ⊞ {gridCustomising ? 'Done' : 'Customise'}
            </button>
            {/* Layout switcher */}
            <LayoutSwitcher current={currentLayout} onChange={setLayout} />
            {/* Outlet switcher — only shown if >1 outlet */}
            {outlets.length > 1 && (
              <div style={{ position: 'relative', flexShrink: 0 }}>
                <button
                  onClick={() => setShowOutletDropdown(v => !v)}
                  style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 7, fontSize: 11, fontWeight: 600, background: 'var(--violet-dim)', border: '1px solid rgba(0,106,255,0.10)', color: 'var(--text-secondary)', cursor: 'pointer', fontFamily: 'inherit' }}>
                  <span>📍</span>
                  <span style={{ maxWidth: 80, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {(outlets.find((o: any) => o.id === activeOutletId) as any)?.name ?? 'Location'}
                  </span>
                  <span style={{ fontSize: 8, opacity: 0.6 }}>▼</span>
                </button>
                {showOutletDropdown && (
                  <div style={{ position: 'absolute', top: '100%', right: 0, zIndex: 200, background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.4)', minWidth: 160, marginTop: 4 }}>
                    {outlets.map((o: any) => (
                      <button key={o.id} onClick={() => {
                        setActiveOutletId(o.id);
                        localStorage.setItem('aria-active-outlet', o.id);
                        localStorage.setItem('pos_outlet_id', o.id);
                        setShowOutletDropdown(false);
                      }} style={{ display: 'block', width: '100%', padding: '10px 14px', textAlign: 'left', border: 'none', background: o.id === activeOutletId ? 'rgba(0,106,255,0.08)' : 'transparent', color: o.id === activeOutletId ? 'var(--violet)' : 'var(--text-primary)', fontSize: 12, fontWeight: o.id === activeOutletId ? 700 : 400, cursor: 'pointer', fontFamily: 'inherit' }}>
                        {o.is_global ? 'Global' : o.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {priceCheckMode && (
            <div className="px-3 py-1.5" style={{ background: 'rgba(139,92,246,0.06)', borderBottom: '1px solid rgba(0,106,255,0.10)' }}>
              <p className="text-xs font-medium" style={{ color: 'var(--violet)' }}>Price check mode — tap product to check price, not add to cart</p>
            </div>
          )}

          {/* Barcode lookup result */}
          {/* ARIA-ATTACH-CUSTOMER-1 — customer-scan affordances. Separate from the product ones
              below on purpose: telling a cashier "Not in your catalogue — add via Products" after
              they scanned a customer's loyalty code is the confusing failure, and the one that
              happens most during setup. */}
          {customerScan && (
            <div className="px-2 pb-1">
              {customerScan.kind === 'looking' && (
                <div className="rounded-lg px-3 py-2 text-xs flex items-center gap-2" style={{ background: 'rgba(139,92,246,0.06)', border: '1px solid rgba(0,106,255,0.12)', color: 'var(--violet)' }}>
                  <span className="w-3 h-3 rounded-full border border-t-transparent animate-spin" style={{ borderColor: 'var(--violet)', borderTopColor: 'transparent' }} />
                  Looking up customer code…
                </div>
              )}

              {customerScan.kind === 'not_found' && (
                <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)' }}>
                  <p className="text-xs font-medium" style={{ color: '#F59E0B' }}>Customer code not recognised</p>
                  <p className="text-[10px] mt-0.5" style={{ color: 'rgba(245,158,11,0.7)' }}>
                    10-digit codes are loyalty codes. {customerScan.code} isn&apos;t registered to a customer here.
                  </p>
                  <p className="text-[10px] mt-0.5" style={{ color: 'rgba(245,158,11,0.5)' }}>
                    Ask them to open their rewards screen, or add them with + Cust.
                  </p>
                  <button onClick={() => setCustomerScan(null)} className="text-[10px] mt-0.5" style={{ color: 'rgba(245,158,11,0.4)' }}>Dismiss</button>
                </div>
              )}

              {customerScan.kind === 'replace' && (
                <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}>
                  <p className="text-xs font-medium" style={{ color: '#F87171' }}>
                    Replace {customerScan.current.name} with {customerScan.incoming.name} on this sale?
                  </p>
                  <p className="text-[10px] mt-0.5" style={{ color: 'rgba(248,113,113,0.7)' }}>
                    A customer is already attached. Points go to whoever is attached at checkout.
                  </p>
                  <div className="flex gap-2 mt-1.5">
                    <button
                      onClick={() => { setCustomer(customerScan.incoming); setPendingRedemption(null); setCustomerScan(null); SFX.scan(); }}
                      className="text-[11px] px-2.5 py-1 rounded-lg font-semibold"
                      style={{ background: 'rgba(239,68,68,0.18)', border: '1px solid rgba(239,68,68,0.4)', color: '#F87171', cursor: 'pointer', fontFamily: 'inherit' }}
                    >
                      Replace
                    </button>
                    <button
                      onClick={() => setCustomerScan(null)}
                      className="text-[11px] px-2.5 py-1 rounded-lg"
                      style={{ background: 'transparent', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', cursor: 'pointer', fontFamily: 'inherit' }}
                    >
                      Keep {customerScan.current.name}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {(barcodeScanning || barcodeLookupHit) && (
            <div className="mx-3 mb-2 mt-1">
              {barcodeScanning ? (
                <div className="rounded-lg px-3 py-2 text-xs flex items-center gap-2" style={{ background: 'rgba(139,92,246,0.06)', border: '1px solid rgba(0,106,255,0.12)', color: 'var(--violet)' }}>
                  <span className="w-3 h-3 rounded-full border border-t-transparent animate-spin" style={{ borderColor: 'var(--violet)', borderTopColor: 'transparent' }} />
                  Looking up barcode…
                </div>
              ) : barcodeLookupHit && (
                <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)' }}>
                  <p className="text-xs font-medium" style={{ color: '#F59E0B' }}>{barcodeLookupHit.name}</p>
                  {barcodeLookupHit.brand && <p className="text-[10px]" style={{ color: 'rgba(245,158,11,0.7)' }}>{barcodeLookupHit.brand}</p>}
                  <p className="text-[10px] mt-0.5" style={{ color: 'rgba(245,158,11,0.5)' }}>Not in your catalogue — add via Products</p>
                  <button onClick={() => setBarcodeLookupHit(null)} className="text-[10px] mt-0.5" style={{ color: 'rgba(245,158,11,0.4)' }}>Dismiss</button>
                </div>
              )}
            </div>
          )}

          {/* Product grid */}
          <div className="pos-product-grid flex-1 overflow-y-auto p-2" {...pressHandlers}>
            {loading ? (
              <div className="grid grid-cols-2 gap-2">
                {[...Array(8)].map((_, i) => (
                  <div key={i} className="rounded-2xl p-3 animate-pulse" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}>
                    <div className="h-12 rounded-lg mb-2" style={{ background: 'var(--bg-ghost)' }} />
                    <div className="h-3 rounded mb-1" style={{ background: 'rgba(255,255,255,0.06)', width: '70%' }} />
                    <div className="h-3 rounded" style={{ background: 'var(--bg-ghost)', width: '45%' }} />
                  </div>
                ))}
              </div>
            ) : displayedProducts.length === 0 ? (
              /* Empty state — additive */
              <EmptyLayoutState
                reason={search.trim().length >= 2
                  ? 'no-search-match'
                  : activeCategory
                    ? 'category-empty'
                    : 'no-products'}
                searchQuery={search}
              />
            ) : (() => {
              // Shared handler for layout components — additive
              const handleLayoutClick = (lp: ProductForTerminal) => {
                if (gridCustomising) return;
                const p = products.find(prod => prod.id === lp.id);
                if (!p) return;
                if (priceCheckMode) { setPriceCheckProd(p); return; }
                checkAndAddToCart(p);
              };
              // Search fallback: always render FastGrid when searching — additive
              const effectiveLayout: TerminalLayout =
                search.trim().length >= 2 ? 'grid' : currentLayout;

              const handleGridReorder = (newIds: string[]) => {
                if (!activeCategoryId) return;
                const prevOrder = productGridOrder;
                const newMap = { ...(productGridOrder ?? {}), [activeCategoryId]: newIds };
                setProductGridOrder(newMap);
                terminalActions.saveProductGridOrder({ product_grid_order: { [activeCategoryId]: newIds } }).then(undefined, () => {
                  setProductGridOrder(prevOrder);
                  console.warn('[POS] Failed to save product order');
                });
              };

              const handleResetCategoryOrder = () => {
                if (!activeCategoryId) return;
                setProductGridOrder(prev => {
                  if (!prev) return null;
                  const next = { ...prev };
                  delete next[activeCategoryId];
                  return Object.keys(next).length ? next : null;
                });
                terminalActions.saveProductGridOrder({ product_grid_order: { [activeCategoryId]: null } }).then(undefined, () => console.warn('[POS] Failed to reset product order'));
              };

              const handleResetAllOrders = () => {
                setProductGridOrder(null);
                terminalActions.saveProductGridOrder({ product_grid_order: null }).then(undefined, () => console.warn('[POS] Failed to reset all product orders'));
              };

              return (
                <>
                  {gridCustomising && effectiveLayout === 'grid' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', background: 'rgba(45,82,64,0.6)', borderBottom: '1px solid rgba(127,184,151,0.2)', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 11, color: '#7FB897', fontWeight: 600, flex: 1, minWidth: 120 }}>Drag to reorder products</span>
                      {activeCategoryId && (
                        <button onClick={handleResetCategoryOrder}
                          style={{ fontSize: 11, padding: '4px 10px', borderRadius: 6, border: '1px solid rgba(127,184,151,0.3)', background: 'transparent', color: 'rgba(127,184,151,0.7)', cursor: 'pointer', fontFamily: 'inherit' }}>
                          Reset product order
                        </button>
                      )}
                      <button onClick={handleResetAllOrders}
                        style={{ fontSize: 11, padding: '4px 10px', borderRadius: 6, border: '1px solid rgba(127,184,151,0.3)', background: 'transparent', color: 'rgba(127,184,151,0.7)', cursor: 'pointer', fontFamily: 'inherit' }}>
                        Reset ALL orders
                      </button>
                      <button onClick={() => setGridCustomising(false)}
                        style={{ fontSize: 11, padding: '4px 10px', borderRadius: 6, border: 'none', background: '#2D5240', color: '#7FB897', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600 }}>
                        Done
                      </button>
                    </div>
                  )}
                  <LayoutWrapper layout={effectiveLayout}>
                    {effectiveLayout === 'shelf' && (
                      <ShelfLayout
                        products={layoutProducts}
                        onProductClick={handleLayoutClick}
                        selectedCategory={activeCategory}
                      />
                    )}
                    {effectiveLayout === 'carousel' && (
                      <CarouselLayout
                        products={layoutProducts}
                        onProductClick={handleLayoutClick}
                        selectedCategory={activeCategory}
                      />
                    )}
                    {effectiveLayout === 'masonry' && (
                      <MasonryLayout
                        products={layoutProducts}
                        onProductClick={handleLayoutClick}
                      />
                    )}
                    {effectiveLayout === 'search-first' && (
                      <SearchFirstLayout
                        products={layoutProducts}
                        onProductClick={handleLayoutClick}
                        recentProductIds={recentProductIds}
                        suggestedProductIds={ariaSuggestedIds}
                      />
                    )}
                    {effectiveLayout === 'grid' && (
                      <FastGridLayout
                        products={layoutProducts}
                        onProductClick={handleLayoutClick}
                        showStock={true}
                        customising={gridCustomising}
                        onReorder={handleGridReorder}
                      />
                    )}
                  </LayoutWrapper>
                </>
              );

              // unreachable — kept for fallback reference
            })()}
          </div>
        </div>

        {/* ── CENTRE: Cart ──────────────────────────────────────── */}
        <div className={`pos-cart-panel flex flex-col overflow-hidden ${mobileTab !== 'cart' ? 'hidden sm:flex' : 'flex'}`}
          style={{ flex: '0 0 360px', width: typeof window !== 'undefined' && window.innerWidth < 640 ? '100%' : 360, height: '100%', background: 'var(--terminal-glass-1,rgba(28,44,36,0.55))', backdropFilter: 'blur(40px) saturate(1.4)', WebkitBackdropFilter: 'blur(40px) saturate(1.4)', borderLeft: '1px solid var(--terminal-sage-rim,rgba(127,184,151,0.18))', minHeight: 0 }}>

          {showReceipt && terminalView !== 'confirm' ? (
            /* ── RECEIPT VIEW (non-confirm, e.g. reprint) ─────── */
            <div className="flex-1 flex items-center justify-center p-4">
              <Receipt
                sale={showReceipt}
                businessName={businessName}
                settings={posSettings}
                template={receiptTemplate}
                onClose={() => { setShowReceipt(null); if (window.innerWidth < 768) setMobileTab('products'); }}
                watermark={trainingMode ? 'TRAINING' : undefined}
              />
            </div>
          ) : (
            /* ── CART VIEW ────────────────────────────────────── */
            <>
              {/* Order type selector — Sprint D, cafe-only, additive */}
              {foodVenue && (
                <OrderTypeSelector value={orderType} onChange={type => {
                  setOrderType(type)
                  if (type === 'dine_in') setShowFloorPlan(true)
                  else if (type === 'takeaway' || type === 'pickup') setShowCustomerCapture(true)
                  else if (type === 'delivery') setShowCustomerCapture(true)
                }} />
              )}
              {/* Table + customer context bar — cafe, additive */}
              {foodVenue && (selectedTable || customerDetails?.name) && (
                <div style={{ display: 'flex', gap: 8, padding: '5px 12px', background: 'var(--violet-dim)', borderBottom: '1px solid rgba(0,106,255,0.10)', fontSize: 11, alignItems: 'center' }}>
                  {selectedTable && <span style={{ color: 'var(--violet)' }}>🪑 {bills.nameWith(selectedTable.id, selectedTable.name)}</span>}
                  {customerDetails?.name && <span style={{ color: 'rgba(255,255,255,0.6)' }}>👤 {customerDetails.name}</span>}
                  {customerDetails?.pickup_time && <span style={{ color: 'rgba(255,255,255,0.4)' }}>⏰ {new Date(customerDetails.pickup_time).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })}</span>}
                  <button onClick={() => { setSelectedTable(null); setCustomerDetails(null) }} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'rgba(255,255,255,0.3)', cursor: 'pointer', fontSize: 13 }}>×</button>
                </div>
              )}
              <SendBar bills={bills} cart={cart} table={selectedTable} total={total} training={trainingMode} onSend={sendOrder} onLeave={clearSale} onTakeBack={c => setCart(c as CartItem[])} onRest={payRest} tips={tips} />
              <KeepBackHint cart={cart} />
              {/* Customer lookup bar — all business types with loyalty, additive */}
              {loyaltyConfig && (
                <CustomerLookupBar
                  selected={customer as LoyaltyCustomer | null}
                  loyaltyConfig={loyaltyConfig}
                  cartTotal={total}
                  outletId={activeOutletId}
                  pendingRedemption={pendingRedemption}
                  rewardOff={rewardOff}
                  rewardItemName={(pendingRedemption?.items?.product_ids.length ?? 0) + (pendingRedemption?.items?.category_ids.length ?? 0) > 1 ? 'an item it covers' : products.find(p => p.id === pendingRedemption?.product_id)?.name ?? null}
                  onSelect={c => {
                    if (!c) { setCustomer(null); setCustomerSearch(''); setPendingRedemption(null); return; }
                    setCustomer({ id: c.id, name: c.name, email: c.email, phone: c.phone, loyalty_points: c.points_balance ?? 0, total_spent: c.total_spent, points_balance: c.points_balance, stamps_count: c.stamps_count, preload_balance: c.preload_balance ?? 0, tags: c.tags, visit_count: c.visit_count, last_visit_at: c.last_visit_at });
                  }}
                  onRedeem={r => {
                    setPendingRedemption(r);
                    if (r.discount_dollars > 0) {
                      setAppliedDiscounts(prev => {
                        const filtered = prev.filter(d => !d.promotion_id.startsWith('loyalty-redeem-'));
                        const entry: AppliedDiscount = { promotion_id: 'loyalty-redeem-' + (r.rule_id ?? 'stamp'), promotion_name: r.reward_redeemed ?? 'Loyalty reward', type: 'amount_off', amount_off: r.discount_dollars, description: r.reward_redeemed ?? 'Loyalty reward', requires_code: false, stacks_with_others: true, stack_priority: 0 };
                        return [...filtered, entry];
                      });
                    }
                  }}
                  onClearRedemption={() => {
                    setPendingRedemption(null);
                    setAppliedDiscounts(prev => prev.filter(d => !d.promotion_id.startsWith('loyalty-redeem-')));
                  }}
                />
              )}
              {/* Cart header */}
              <div ref={cartAnchor} className="flex-shrink-0 px-4 py-2 flex items-center gap-2" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Order</span>
                {cart.length > 0 && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: 'var(--violet-dim)', border: '1px solid rgba(0,106,255,0.15)', color: 'var(--violet)' }}>
                    {cart.reduce((s, i) => s + i.qty, 0)} item{cart.reduce((s, i) => s + i.qty, 0) !== 1 ? 's' : ''}
                  </span>
                )}
                <span className="flex-1" />
                {cart.length > 0 && (
                  <button onClick={() => setShowLaybyModal(true)}
                    className="text-xs px-2.5 py-1.5 rounded-lg transition-colors"
                    style={{ border: '1px solid rgba(139,92,246,0.35)', color: 'var(--violet)' }}>
                    Layby
                  </button>
                )}
                {cart.length > 0 && (
                  <button onClick={() => parkSale()}
                    className="text-xs px-2.5 py-1.5 rounded-lg transition-colors"
                    style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>
                    Park
                  </button>
                )}
                {cart.length > 0 && (
                  <button onClick={confirmClear}
                    className="text-xs px-2.5 py-1.5 rounded-lg transition-colors"
                    style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>
                    Clear
                  </button>
                )}

              </div>



              {/* Cart items — scrollable region, flex-1 fills remaining height */}
              <div className="cart-items">
                {cart.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center px-6 py-12">
                    <div style={{ width: 52, height: 52, borderRadius: 15, border: '1px dashed rgba(127,184,151,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="rgba(0,106,255,0.12)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>
                    </div>
                    <p style={{ fontSize: 12, color: 'rgba(127,184,151,0.25)', lineHeight: 1.6 }}>Tap a product<br/>to begin</p>
                  </div>
                ) : cart.map(item => {
                  const key = cartKey(item);
                  const lineTotal = item.unitPrice * item.qty * (1 - (item.discount_percent ?? 0) / 100);
                  return (
                    <div key={key}
                      className="cart-line"
                      onClick={() => setSelectedItem(item.product.id)}
                      style={{ background: selectedItem === item.product.id ? 'rgba(127,184,151,0.08)' : undefined, borderColor: selectedItem === item.product.id ? 'var(--terminal-sage-rim,rgba(127,184,151,0.18))' : undefined }}>
                      <div className="cart-thumb">
                        <ProductImage product={{ id: item.product.id, name: item.label ?? item.product.name, category: item.product.pos_categories?.name ?? null, image_url: (item.product as any).image_url ?? null, image_source: (item.product as any).image_source ?? null }} size={56} showShadow={false} />
                      </div>
                      <div className="cart-line-info">
                        <div className="cart-line-name">{item.label ?? item.product.name}</div>
                        {item.price_why && <div data-added="ms-price" style={{ fontSize: 13, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{item.price_why}, was A${(item.price_base ?? 0).toFixed(2)}{item.qty > 1 ? ' each' : ''}</div>}
                        {item.item_notes && <div data-added="pos-1" style={{ fontSize: 11, fontWeight: 600, color: 'var(--violet)', overflowWrap: 'anywhere' }}>📝 {item.item_notes}</div>}
                        {(item.seat || item.course) && <div data-added="pos-2" style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{[item.course ? 'Course ' + item.course : '', item.seat ? 'Seat ' + item.seat : ''].filter(Boolean).join(', ')}</div>}
                        <div className="cart-line-meta">
                          {item.modifierDetails && item.modifierDetails.length > 0
                            ? item.modifierDetails.map(m => m.name).join(', ')
                            : (item.product.pos_categories?.name ?? '')}
                        </div>
                      </div>
                      <div className="qty-control">
                        <button className="qty-btn" onClick={e => { e.stopPropagation(); updateQty(key, item.qty - 1); }}>−</button>
                        <span className="qty-num">{item.qty}</span>
                        <button className="qty-btn" onClick={e => { e.stopPropagation(); updateQty(key, item.qty + 1); }}>+</button>
                      </div>
                      <div className="cart-line-price" style={item.unitPrice === 0 ? { color: '#f87171' } : {}}>
                        {item.unitPrice === 0 ? (
                          <span style={{ fontSize: 11 }} title="No price set — edit this product in Products">⚠ $0.00</span>
                        ) : (
                          <>
                            {(item.discount_percent ?? 0) > 0 && (
                              <span style={{ fontSize: 10, textDecoration: 'line-through', color: 'var(--text-tertiary)', display: 'block', textAlign: 'right' }}>
                                ${(item.unitPrice * item.qty).toFixed(2)}
                              </span>
                            )}
                            ${lineTotal.toFixed(2)}
                          </>
                        )}
                      </div>
                      {/* Sprint H: per-line kebab menu */}
                      <CartLineMenu
                        canOverride={canOverridePrice}
                        onOverridePrice={() => setPriceOverride({ index: cart.indexOf(item), line: item })}
                        onEditNotes={() => setEditNotesState({ index: cart.indexOf(item), line: item })}
                        onSetSeat={bills.on && !item.bill ? () => bills.setLineAt(cart.indexOf(item)) : undefined}
                        onRemove={() => { updateQty(key, 0); }}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Agent upsell prompt — shown after adding a product with a linked upsell */}
              {agentUpsellProduct && (
                <div style={{ flexShrink: 0, margin: '4px 12px 0', padding: '8px 12px', borderRadius: 10, background: 'rgba(127,184,151,0.06)', border: '1px solid rgba(127,184,151,0.15)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 10, color: '#7FB897', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>Aria suggests</div>
                      <div style={{ fontSize: 12, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Add {agentUpsellProduct.name}?</div>
                      <div style={{ fontSize: 10, color: 'var(--text-tertiary)', fontFamily: "'JetBrains Mono',monospace" }}>${agentUpsellProduct.price.toFixed(2)}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                      <button onClick={() => { checkAndAddToCart(agentUpsellProduct); setAgentUpsellProduct(null); }} style={{ padding: '5px 10px', borderRadius: 7, border: 'none', background: '#7FB897', color: '#1D2E25', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Add</button>
                      <button onClick={() => setAgentUpsellProduct(null)} style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid rgba(255,255,255,0.1)', background: 'none', color: 'rgba(255,255,255,0.3)', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}>Skip</button>
                    </div>
                  </div>
                </div>
              )}

              {/* Fixed bottom: discount pills + aria card + totals + charge */}
              <div style={{ flexShrink: 0 }}>


                {/* Aria inline suggestion card */}
                {cart.length > 0 && (
                  <AriaInlineCard
                    cartItems={cartForAria}
                    products={products}
                    customer={customer ? { name: customer.name } : null}
                    onAddSuggestion={p => { void checkAndAddToCart(p as Product); }}
                  />
                )}

                {/* Live POS Intelligence — low stock, win-back, staffing, slow patch */}
                <LiveIntelligenceBadges
                  cart={cart.map(c => ({ product: c.product, qty: c.qty }))}
                  customer={customer ? { id: customer.id, name: customer.name ?? undefined, last_visit_at: (customer as { last_visit_at?: string | null }).last_visit_at ?? null } : null}
                />


                {/* Discount Bar — Sprint I, cafe-only, additive */}
                {/* POS-1 — every business: a bottle shop's promotions never came off the bill */}
                {cart.length > 0 && (
                  <DiscountBar
                    businessType={businessType}
                    outsideFood={!foodVenue}
                    takenOff={takenOffRef.current}
                    cart={cartForDiscount}
                    customerId={customer?.id ?? null}
                    appliedDiscounts={allDiscounts}
                    onApply={d => setAppliedDiscounts(prev => prev.some(x => x.promotion_id === d.promotion_id) ? prev : [...prev, d])}
                    onRemove={pid => { if (pid.startsWith('loyalty-redeem-')) setPendingRedemption(null); setAppliedDiscounts(prev => prev.filter(x => x.promotion_id !== pid)); }}
                    manualDiscountAmount={manualDiscountAmt}
                    onManualDiscount={(amt) => setManualDiscountAmt(amt)}
                  />
                )}

                {/* Pay panel — totals + grand total halo + charge + quick actions */}
                {cart.length > 0 && (() => {
                  const promoOff = allDiscounts.reduce((s, d) => s + d.amount_off, 0) + manualDiscountAmt;
                  const discountAmt = cart.reduce((s, i) => s + i.unitPrice * i.qty * ((i.discount_percent ?? 0) / 100), 0) + promoOff;
                  const tFloor = Math.floor(total);
                  const tCents = String(Math.round((total - tFloor) * 100)).padStart(2, '0');
                  return (
                    <>
                      <div className="cart-totals">
                        <div className="totals-row">
                          <span>Subtotal</span>
                          <span className="value">A${subtotal.toFixed(2)}</span>
                        </div>
                        <div className="totals-row">
                          <span>GST (10% inc.)</span>
                          <span className="value">A${taxAmount.toFixed(2)}</span>
                        </div>
                        {dayExtra.map(l => <div key={l.name} className="totals-row"><span>{l.name}</span><span className="value">A${l.amount.toFixed(2)}</span></div>)}
                        {discountAmt > 0 && (
                          <div className="totals-row discount">
                            <span>Discount</span>
                            <span className="value">−A${discountAmt.toFixed(2)}</span>
                          </div>
                        )}
                      </div>
                      <div style={{ padding: '0 16px' }}>
                        <div className="totals-grand">
                          <div className="totals-grand-label-block">
                            <span className="totals-grand-label">Total</span>
                            <span className="totals-grand-sub">
                              {cart.length} item{cart.length === 1 ? '' : 's'}
                              {customer ? ` · ${customer.name?.split(' ')[0]}` : ''}
                            </span>
                          </div>
                          <span className="totals-grand-value">
                            A${tFloor}<span className="cents">.{tCents}</span>
                          </span>
                        </div>
                      </div>
                      {/* Loyalty earn/redeem preview — Sprint G, cafe + loyalty, additive */}
                      {loyaltyConfig && customer && (() => {
                        const earnPts = Math.floor(roundedTotal * (loyaltyConfig.points_per_dollar ?? 1));
                        const redeemThreshold = Math.round(100 / (loyaltyConfig.point_value_cents ?? 1));
                        const canRedeem = (customer.points_balance ?? customer.loyalty_points ?? 0) >= redeemThreshold && !heldAtTill(loyaltyConfig, customer.id);
                        // TILL-FIX-1 P2 — this button changed its own label and nothing else: no money came off and no points
                        // were taken. It now redeems, through the same path as the reward chips above.
                        const redeemActive = pendingRedemption?.rule_id === null && pendingRedemption.type === 'points';
                        const redeemWorth = redeemThreshold * (loyaltyConfig.point_value_cents ?? 1) / 100;
                        const redeemDiscount = redeemActive ? Math.min((customer.points_balance ?? customer.loyalty_points ?? 0), redeemThreshold) * (loyaltyConfig.point_value_cents ?? 1) / 100 : 0;
                        return (
                          <div style={{ padding: '6px 16px', display: 'flex', flexDirection: 'column', gap: 5 }}>
                            {earnPts > 0 && (
                              <div style={{ fontSize: 11, color: 'var(--violet)', fontWeight: 600 }}>
                                +{earnPts} point{earnPts !== 1 ? 's' : ''} earned this sale
                              </div>
                            )}
                            {canRedeem && (redeemActive || (!pendingRedemption && subtotal >= redeemWorth)) && (
                              <button onClick={() => {
                                setRedeemActive(!redeemActive);
                                setAppliedDiscounts(prev => {
                                  const rest = prev.filter(d => !d.promotion_id.startsWith('loyalty-redeem-'));
                                  return redeemActive ? rest : [...rest, { promotion_id: 'loyalty-redeem-points', promotion_name: redeemThreshold + ' points', type: 'amount_off', amount_off: redeemWorth, description: redeemThreshold + ' points', requires_code: false, stacks_with_others: true, stack_priority: 0 } as AppliedDiscount];
                                });
                                setPendingRedemption(redeemActive ? null : { rule_id: null, type: 'points', points_delta: -redeemThreshold, stamps_delta: 0, reward_redeemed: redeemThreshold + ' points', discount_dollars: redeemWorth });
                              }}
                                style={{ textAlign: 'left', background: redeemActive ? 'var(--violet-dim)' : 'transparent', border: "1px solid " + (redeemActive ? 'rgba(139,92,246,0.4)' : 'rgba(0,106,255,0.12)'), borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11, fontWeight: 700, color: 'var(--violet)' }}>
                                {redeemActive ? `✓ Redeeming ${redeemThreshold} pts = −A$${redeemDiscount.toFixed(2)}` : `Redeem ${redeemThreshold} pts = −A$${((redeemThreshold * (loyaltyConfig.point_value_cents ?? 1)) / 100).toFixed(2)}`}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                      <div className="cart-action">
                        {!registerIsOpen && !registerLoading ? (
                          <button className="charge-btn" onClick={() => setShowRegisterModal(true)}>
                            <span>Open Register to Sell</span>
                            <span className="arrow">→</span>
                          </button>
                        ) : (
                          <>
                            <button data-tour="test_sale" className="charge-btn"
                              onClick={() => {
                                if (roundedTotal <= 0 && !rewardPaysAll) { alert('Please set prices for all items before charging.'); return; }
                                if (registerIsOpen) setTerminalView('checkout');
                              }}
                              disabled={!registerIsOpen || processing || (roundedTotal <= 0 && !rewardPaysAll)}
                              style={{ opacity: (!registerIsOpen || (roundedTotal <= 0 && !rewardPaysAll)) ? 0.4 : 1 }}>
                              <span>Charge A${roundedTotal.toFixed(2)}</span>
                              <span className="arrow">→</span>
                            </button>
                            <div className="cart-quick-actions">
                              <button className="quick-action"
                                onClick={() => { setPayMethod('card'); setTerminalView('checkout'); }}>
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>
                                EFTPOS
                              </button>
                              <button className="quick-action"
                                onClick={() => { setPayMethod('cash'); setTerminalView('checkout'); }}>
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v12M9 9h6M9 15h6"/></svg>
                                Cash
                              </button>
                              <button className="quick-action"
                                onClick={() => setShowLaybyModal(true)}>
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="6" y="3" width="12" height="18" rx="2"/><path d="M11 17h2"/></svg>
                                Layby
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>{/* end fixed bottom */}
            </>
          )}
        </div>

      </div>

      {/* Online orders bell drawer — Sprint J, cafe-only */}
      {showOnlineBell && pendingOnlineOrders.length > 0 && (
        <div style={{ position: 'fixed', top: 48, right: 0, width: 320, zIndex: 410, background: 'var(--pos-elevated,#162030)', borderLeft: '1px solid rgba(245,158,11,0.3)', borderBottom: '1px solid rgba(245,158,11,0.3)', borderBottomLeftRadius: 14, boxShadow: '0 8px 32px rgba(0,0,0,0.5)', fontFamily: "'Manrope',sans-serif", maxHeight: '60vh', overflowY: 'auto' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid rgba(255,255,255,0.07)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#F59E0B' }}>🔔 Incoming online orders</span>
            <button onClick={() => setShowOnlineBell(false)} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', fontSize: 18 }}>×</button>
          </div>
          <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {pendingOnlineOrders.map(o => (
              <div key={o.id} style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 10, padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#e8f4f8' }}>{o.order_number} · {o.customer_name}</div>
                  <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>A${(o.total ?? 0).toFixed(2)}</div>
                </div>
                <button
                  onClick={async () => {
                    await terminalActions.setOnlineOrderStatus(o.id, { status: 'confirmed' })
                    setPendingOnlineOrders(prev => prev.filter(x => x.id !== o.id))
                  }}
                  style={{ padding: '5px 10px', borderRadius: 7, border: 'none', background: 'var(--violet)', color: '#0f1a26', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>
                  Confirm
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KDS Tracker drawer - cafe-only, additive */}
      {showKdsTracker && foodVenue && (
        <div style={{ position: 'fixed', right: 0, top: 0, bottom: 0, width: 320, background: 'var(--pos-elevated,#162030)', borderLeft: '1px solid rgba(0,106,255,0.12)', zIndex: 400, overflowY: 'auto', padding: 16, fontFamily: "'Manrope',sans-serif" }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <p style={{ fontWeight: 700, color: 'var(--violet)', margin: 0, fontSize: 14 }}>Kitchen Status</p>
            <button onClick={() => { setShowKdsTracker(false); setKdsReadyOrders([]); }} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', fontSize: 20 }}>x</button>
          </div>
          <KdsTracker businessId={businessId} />
          <a href='/pos/kitchen' target='_blank' style={{ display: 'block', marginTop: 16, textAlign: 'center', fontSize: 11, color: 'rgba(127,184,151,0.6)', textDecoration: 'none' }}>Open full Kitchen Display</a>
        </div>
      )}

      {/* ── ARIA FLOATING PANEL ────────────────────────────────────── */}

      {/* Backdrop — desktop only when ariaOpen */}
      {ariaOpen && (
        <div
          className="hidden sm:block"
          onClick={() => setAriaOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 98, background: 'rgba(0,0,0,0.2)', backdropFilter: 'blur(2px)' }}
        />
      )}

      {/* Panel — mobile: shows as mobileTab, desktop: floating */}
      <div
        className={`flex flex-col overflow-hidden ${mobileTab !== 'aria' ? 'hidden sm:flex' : 'flex'}`}
        style={{
          position: 'fixed',
          top: 0, right: 0, bottom: 0,
          width: 340,
          zIndex: 99,
          background: 'var(--bg-surface)',
          boxShadow: 'var(--shadow-lg)',
          transform: ariaOpen || mobileTab === 'aria' ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 300ms cubic-bezier(0.16,1,0.3,1)',
          visibility: ariaOpen || mobileTab === 'aria' ? 'visible' : 'hidden',
        }}>

        {/* Panel header */}
        <div className="flex-shrink-0 px-4 py-3.5 flex items-center justify-between relative overflow-hidden"
          style={{ borderBottom: '1px solid rgba(139,92,246,0.1)' }}>
          <div style={{ position: 'absolute', top: -30, right: -20, width: 80, height: 80, borderRadius: '50%', background: 'radial-gradient(circle,rgba(0,106,255,0.18),transparent 70%)', filter: 'blur(20px)', animation: 'orb-breathe 4s ease-in-out infinite', pointerEvents: 'none' }} />
          <div className="flex items-center gap-2 relative z-10">
            <span style={{ fontFamily: "'Instrument Serif',serif", fontStyle: 'italic', fontSize: 18, color: 'var(--violet)' }}>Aria</span>
            <div className="relative">
              <span className="w-1.5 h-1.5 rounded-full block" style={{ background: 'var(--success)' }} />
              <span className="absolute inset-0 w-1.5 h-1.5 rounded-full animate-ping" style={{ background: 'var(--success)', opacity: 0.75 }} />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <kbd className="text-[10px] rounded px-1.5 py-0.5" style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)', fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-tertiary)' }}>⌘K</kbd>
            <div
              onClick={() => { setAriaOpen(false); setMobileTab('products'); }}
              style={{ cursor: 'pointer', fontSize: 18, color: 'var(--text-tertiary)', lineHeight: 1, padding: '0 2px' }}>×</div>
          </div>
        </div>

        {/* Proactive alerts */}
        <div className="flex-shrink-0 px-3 py-2 space-y-1.5">
          {ageRestrictedInCart && (
            <div className="rounded-[10px] px-2.5 py-1.5 text-xs flex items-center gap-1.5 font-semibold" style={{ background: 'var(--destructive-bg)', border: '1px solid rgba(255,22,0,0.10)', color: 'var(--destructive)' }}>
              🔞 ID check required
            </div>
          )}
          {(displaySuggestion || suggestionLoading) && customer && (
            <div className="flex-shrink-0 px-3 py-2" style={{ background: 'rgba(127,184,151,0.06)', borderBottom: '1px solid rgba(127,184,151,0.12)' }}>
              {suggestionLoading ? (
                <p className="text-[11px]" style={{ color: 'rgba(127,184,151,0.5)' }}>Aria is preparing a suggestion…</p>
              ) : displaySuggestion ? (
                <div>
                  <p className="text-[10px] font-semibold mb-1.5" style={{ color: '#7FB897', letterSpacing: '0.06em', textTransform: 'uppercase' }}>Aria suggestion</p>
                  <p className="text-xs mb-2" style={{ color: '#e8ede7' }}>{displaySuggestion.offer_text} ({displaySuggestion.discount_pct}% off)</p>
                  <div className="flex gap-2">
                    <button onClick={() => { terminalActions.decideDisplaySuggestion({ id: displaySuggestion.id, decision: 'approved' }).catch(() => {}); if (typeof BroadcastChannel !== 'undefined') { const bc = new BroadcastChannel('aria-pos-display'); bc.postMessage({ type: 'display_suggestion', offer_text: displaySuggestion.offer_text, discount_pct: displaySuggestion.discount_pct, customer_name: customer ? customer.name : '' }); bc.close(); } setDisplaySuggestion(null); }} className="text-[11px] px-2.5 py-1 rounded-lg font-semibold" style={{ background: 'rgba(127,184,151,0.2)', border: '1px solid rgba(127,184,151,0.4)', color: '#7FB897', cursor: 'pointer', fontFamily: 'inherit' }}>Show on display</button>
                    <button onClick={() => { terminalActions.decideDisplaySuggestion({ id: displaySuggestion.id, decision: 'rejected' }).catch(() => {}); setDisplaySuggestion(null); }} className="text-[11px] px-2.5 py-1 rounded-lg" style={{ border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.3)', cursor: 'pointer', fontFamily: 'inherit', background: 'none' }}>Skip</button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
          {loyaltyCustomer && (
            <div className="rounded-[10px] px-2.5 py-1.5 text-xs flex items-center gap-1.5 font-semibold" style={{ background: 'var(--violet-dim)', border: '1px solid rgba(0,106,255,0.10)', color: 'var(--violet)' }}>
              ⭐ {customer!.name} has {customer!.loyalty_points} loyalty points
            </div>
          )}
          {lowStockItems.slice(0, 2).map(p => (
            <div key={p.id} className="rounded-[10px] px-2.5 py-1.5 text-xs flex items-center gap-1.5 font-semibold" style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.15)', color: '#F59E0B' }}>
              ⚠️ {p.name} at {p.stock_quantity} units
            </div>
          ))}
        </div>

        {/* Product suggestions */}
        {(suggestions.length > 0 || suggestionsLoading) && (
          <div className="flex-shrink-0 px-3 pb-2">
            <p className="text-[10px] uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-tertiary)' }}>Often bought together</p>
            {suggestionsLoading ? (
              <div className="h-6 rounded animate-pulse w-2/3" style={{ background: 'var(--bg-ghost)' }} />
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map(s => {
                  const prod = products.find(p => p.id === s.id);
                  return (
                    <button key={s.id}
                      onClick={() => prod && checkAndAddToCart(prod)}
                      disabled={!prod}
                      className="text-xs rounded-lg px-2.5 py-1.5 disabled:opacity-40 transition-all"
                      style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}
                      onMouseEnter={e => { const el = e.currentTarget as HTMLButtonElement; el.style.border = '1px solid rgba(0,106,255,0.18)'; el.style.background = 'rgba(139,92,246,0.06)'; }}
                      onMouseLeave={e => { const el = e.currentTarget as HTMLButtonElement; el.style.border = '1px solid var(--border-default)'; el.style.background = 'var(--bg-elevated)'; }}>
                      {s.name} <span style={{ color: 'var(--violet)', fontFamily: "'JetBrains Mono',monospace" }}>+A${s.price?.toFixed(2)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Aria chat */}
        <div className="flex-1 overflow-y-auto px-3 pb-2 space-y-2 min-h-0">
          {chatMessages.length === 0 && (
            <p className="text-xs text-center pt-4 px-2" style={{ color: 'var(--text-tertiary)' }}>
              Ask about products, GST, stock levels, or today's sales.
            </p>
          )}
          {chatMessages.slice(-6).map((m, i) => (
            m.role === 'user' ? (
              <div key={i} className="flex justify-end">
                <div className="max-w-[90%] rounded-[10px] px-3 py-2 text-xs leading-snug"
                  style={{ background: 'var(--violet-dim)', border: '1px solid rgba(0,106,255,0.12)', color: 'var(--text-primary)' }}>
                  {m.content}
                </div>
              </div>
            ) : m.structured && (m.structured.cards?.length || m.structured.data_tables?.length || m.structured.chart || m.structured.actions?.length) ? (
              <div key={i} className="flex justify-start">
                <div className="max-w-[98%] rounded-[10px] px-3 py-2" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <AriaChatMessage response={m.structured} onAction={handleAriaAction} />
                </div>
              </div>
            ) : (
              <div key={i} className="flex justify-start">
                <div className="max-w-[90%] rounded-[10px] px-3 py-2 text-xs leading-snug"
                  style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                  {m.content}
                </div>
              </div>
            )
          ))}
          {chatLoading && (
            <div className="flex justify-start">
              <div className="rounded-[10px] px-3 py-2" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                <AriaChatMessage response={{ message: '', cards: [] }} isLoading={true} />
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Ask Aria input */}
        <div className="flex-shrink-0 px-3 pb-2">
          <div className="flex gap-1.5 items-center rounded-[10px] px-3 py-2.5" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)' }}>
            <input value={chatInput} onChange={e => setChatInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAriaChat(); } }}
              placeholder="Ask Aria…"
              className="flex-1 text-xs bg-transparent outline-none"
              style={{ color: 'var(--text-primary)' }} />
            <button onClick={sendAriaChat} disabled={!chatInput.trim() || chatLoading}
              className="w-7 h-7 rounded-lg text-xs disabled:opacity-40 flex items-center justify-center flex-shrink-0 text-white"
              style={{ background: 'var(--violet)' }}>↑</button>
          </div>
        </div>

        {/* Log missed sale */}
        <div className="flex-shrink-0 px-3 pb-2">
          <button onClick={() => setShowMissedModal(true)}
            className="w-full rounded-[10px] py-2 text-xs transition-all"
            style={{ border: '1px dashed var(--border-strong)', color: 'var(--text-tertiary)' }}>
            Log missed sale
          </button>
        </div>

        {/* Parked sales */}
        {parkedSales.length > 0 && (
          <div className="flex-shrink-0 px-3 py-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <p className="text-[10px] uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-tertiary)' }}>Held sales ({parkedSales.length})</p>
            <div className="space-y-1">
              {parkedSales.slice(0, 3).map(p => (
                <button key={p.id} onClick={() => restoreParked(p)}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition-colors"
                  style={{ background: 'var(--bg-input)', border: '1px solid var(--border-subtle)' }}>
                  <span className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>{p.label || 'Sale'} · {Array.isArray(p.items) ? p.items.length : 0} items</span>
                  <span className="text-xs font-medium flex-shrink-0 ml-2" style={{ fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-primary)' }}>A${(p.total || 0).toFixed(2)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Recent sales */}
        <div className="flex-shrink-0" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <div className="px-4 py-2">
            <p className="text-[10px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>Recent sales</p>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-3 min-h-0" style={{ maxHeight: '140px' }}>
          {recentSales.length === 0 ? (
            <p className="text-xs text-center py-4" style={{ color: 'var(--text-tertiary)' }}>No sales yet this session</p>
          ) : (
            <div>
              {recentSales.map(s => (
                <div key={s.id} className="py-2 group flex items-center gap-2" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between text-[10px] mb-0.5" style={{ color: 'var(--text-tertiary)' }}>
                      <span>#{s.id.slice(-6).toUpperCase()}</span>
                      <span>{s.time.toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{s.items} item{s.items !== 1 ? 's' : ''}</span>
                      <span className="text-xs font-semibold" style={{ fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-primary)' }}>A${s.total.toFixed(2)}</span>
                    </div>
                  </div>
                  <button onClick={() => setReprintSale(s)}
                    className="opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 text-base"
                    title="Reprint receipt">
                    🖨️
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── FLOATING ASK ARIA BUTTON — removed in v4 (replaced by inline cart card) */}

      {/* Mobile bottom tab bar */}
      <div data-pos="tab-bar" className="sm:hidden flex-shrink-0 h-16 grid grid-cols-3" style={{ background: 'var(--bg-base)', borderTop: '1px solid var(--border-subtle)' }}>
        {([
          { tab: 'products' as const, label: 'Products', icon: '🛍️' },
          { tab: 'cart' as const, label: `Cart${cart.length > 0 ? ` (${cart.reduce((s,i)=>s+i.qty,0)})` : ''}`, icon: '🛒' },
          { tab: 'aria' as const, label: 'Aria', icon: '✦' },
        ]).map(t => (
          <button key={t.tab} onClick={() => setMobileTab(t.tab)}
            className="flex flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors"
            style={{ color: mobileTab === t.tab ? 'var(--violet)' : 'var(--text-tertiary)' }}>
            <span className="text-lg">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* ══ MODALS ══════════════════════════════════════════════ */}

      {/* Variant / Modifier modal */}
      {variantModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--bg-ghost)' }}>
          <div className="rounded-2xl w-full max-w-sm overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>{variantModal.product.name}</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
                Base A${variantModal.product.price.toFixed(2)} — select options below
              </p>
            </div>
            <div className="px-6 py-4 space-y-5 max-h-[60vh] overflow-y-auto" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              {variantModal.variantGroups.map(g => (
                <div key={g.id}>
                  <p className="text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>{g.name}</p>
                  <div className="flex flex-wrap gap-2">
                    {(g.values as string[]).map(v => {
                      const priceNote = g.affects_price && g.price_map[v] != null ? ` · A$${g.price_map[v].toFixed(2)}` : '';
                      return (
                        <button key={v} onClick={() => setSelectedVariants(p => ({ ...p, [g.id]: v }))}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            selectedVariants[g.id] === v ? '' : ''} style={selectedVariants[g.id] === v ? { background: 'var(--violet)', border: '1px solid rgba(139,92,246,0.6)', color: '#fff' } : { background: 'var(--bg-surface)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }
                          }`}>
                          {v}{priceNote}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {variantModal.modifiers.length > 0 && (
                <div>
                  <p className="text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>Extras</p>
                  <div className="space-y-2">
                    {variantModal.modifiers.map(m => (
                      <label key={m.id} className="flex items-center gap-3 cursor-pointer">
                        <input type="checkbox" checked={!!selectedMods[m.id]}
                          onChange={e => setSelectedMods(p => ({ ...p, [m.id]: e.target.checked }))}
                          className="w-4 h-4 accent-gray-900" />
                        <span className="text-xs flex-1" style={{ color: 'var(--text-primary)' }}>{m.name}</span>
                        {m.price_adjustment !== 0 && (
                          <span className="text-xs" style={{ color: 'var(--text-tertiary)', fontFamily: "'JetBrains Mono',monospace" }}>
                            {m.price_adjustment > 0 ? '+' : ''}A${m.price_adjustment.toFixed(2)}
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <p className="text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>Quantity</p>
                <div className="flex items-center gap-3">
                  <button onClick={() => setVariantQty(q => Math.max(1, q - 1))}
                    className="w-8 h-8 rounded-full flex items-center justify-center" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>−</button>
                  <span className="text-base font-bold w-6 text-center" style={{ color: 'var(--text-primary)' }}>{variantQty}</span>
                  <button onClick={() => setVariantQty(q => q + 1)}
                    className="w-8 h-8 rounded-full flex items-center justify-center" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>+</button>
                </div>
              </div>
            </div>
            <div className="px-6 pb-5 flex gap-2">
              <button onClick={() => setVariantModal(null)}
                className="flex-1 py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)', background: 'var(--bg-input)' }}>Cancel</button>
              <button onClick={confirmVariantSelection}
                className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold" style={{ background: 'var(--violet)' }}>
                Add to cart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Open Register modal */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--bg-ghost)' }}>
          <div className="rounded-2xl w-full max-w-sm overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Open Register</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>Enter opening float to start trading.</p>
            </div>
            <div className="px-6 py-5 space-y-4">
              <div>
                <label className="text-xs font-medium text-gray-500 block mb-1.5">Opening float (A$)</label>
                <input type="number" min="0" step="0.01" value={openingFloat}
                  onChange={e => setOpeningFloat(e.target.value)}
                  className="w-full rounded-xl px-4 py-2.5 text-lg font-bold outline-none" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-surface)', fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-primary)' }} autoFocus />
              </div>
              {registerError && <p className="text-xs rounded-lg px-3 py-2" style={{ color: 'var(--destructive)', background: 'var(--destructive-bg)', border: '1px solid rgba(255,22,0,0.10)' }}>{registerError}</p>}
            </div>
            <div className="px-6 pb-5 flex gap-2">
              <button onClick={() => { setShowRegisterModal(false); setRegisterError(null); }}
                className="flex-1 py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)', background: 'var(--bg-input)' }}>Cancel</button>
              <button onClick={openRegister} disabled={openingRegister}
                className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2" style={{ background: 'var(--violet)' }}>
                {openingRegister ? <><Spinner /> Opening…</> : 'Open Register'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Close Register modal */}
      {showCloseModal && registerSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--bg-ghost)' }}>
          <div className="rounded-2xl w-full max-w-sm overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Close Register</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
                Opened {new Date(registerSession.opened_at).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })} · Float A${(registerSession.opening_float || 0).toFixed(2)}
              </p>
            </div>
            <div className="px-6 py-5 space-y-4">
              {bills.on && <OpenBillsAtClose />}
              <button type="button" data-added="m34" onClick={() => { setShowCloseModal(false); setClosingDay(registerSession); }} style={{ width: '100%', minHeight: 44, borderRadius: 12, border: '1px solid var(--border-default)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Close the day step by step</button>
              <div>
                <label className="text-xs font-medium text-gray-500 block mb-1.5">Closing float counted (A$)</label>
                <input type="number" min="0" step="0.01" value={closingFloat}
                  onChange={e => setClosingFloat(e.target.value)} placeholder="0.00"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-lg font-bold font-mono text-gray-900 outline-none focus:ring-2 focus:ring-red-500" autoFocus />
              </div>
              {registerError && <p className="text-xs rounded-lg px-3 py-2" style={{ color: 'var(--destructive)', background: 'var(--destructive-bg)', border: '1px solid rgba(255,22,0,0.10)' }}>{registerError}</p>}
            </div>
            <div className="px-6 pb-5 flex gap-2">
              <button onClick={() => { setShowCloseModal(false); setRegisterError(null); }}
                className="flex-1 py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)', background: 'var(--bg-input)' }}>Cancel</button>
              <button onClick={closeRegister} disabled={closingRegister}
                className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2" style={{ background: 'var(--destructive)' }}>
                {closingRegister ? <><Spinner /> Closing…</> : 'Close Register'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Parked sales drawer */}
      {showParked && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 md:items-center" style={{ background: 'var(--bg-ghost)' }}>
          <div className="rounded-2xl w-full max-w-md overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Parked Sales</h2>
              <button onClick={() => setShowParked(false)} className="text-xl leading-none" style={{ color: 'var(--text-tertiary)' }}>×</button>
            </div>
            <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto">
              {parkedSales.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-4">No parked sales. Press F8 to park.</p>
              ) : parkedSales.map(p => (
                <button key={p.id} onClick={() => restoreParked(p)}
                  className="w-full flex items-center gap-3 p-4 rounded-xl transition-all text-left" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-default)' }}>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{p.label || 'Parked Sale'}</p>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
                      {Array.isArray(p.items) ? p.items.length : 0} items · {new Date(p.created_at).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-sm font-bold" style={{ fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-primary)' }}>A${(p.total || 0).toFixed(2)}</p>
                    <p className="text-[10px] mt-0.5" style={{ color: 'var(--violet)' }}>Restore →</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Layby modal — additive */}
      {showLaybyModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 55, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'var(--bg-ghost)' }}>
          <div style={{ background: 'var(--bg-ghost)', border: '1px solid rgba(0,106,255,0.18)', borderRadius: 20, width: '100%', maxWidth: 420, overflow: 'hidden', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div style={{ padding: '18px 22px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>Save as Layby</div>
                {customer && <div style={{ fontSize: 12, color: 'var(--violet)', marginTop: 2 }}>{customer.name}</div>}
                {!customer && <div style={{ fontSize: 12, color: '#F87171', marginTop: 2 }}>⚠ No customer selected</div>}
              </div>
              <button onClick={() => setShowLaybyModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-tertiary)', fontSize: 20, cursor: 'pointer' }}>×</button>
            </div>
            <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--text-secondary)' }}>
                <span>Cart total</span>
                <span style={{ fontFamily: "'JetBrains Mono',monospace", fontWeight: 700, color: 'var(--text-primary)' }}>A${laybyTotal.toFixed(2)}</span>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 6, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Deposit (default 20% = A${(laybyTotal * 0.2).toFixed(2)})
                </label>
                <input type="number" value={laybyDeposit} onChange={e => setLaybyDeposit(e.target.value)}
                  placeholder={`${(laybyTotal * 0.2).toFixed(2)}`}
                  style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-default)', borderRadius: 9, padding: '10px 13px', fontSize: 14, color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 6, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Due date (default +30 days)
                </label>
                <input type="date" value={laybyDueDate} onChange={e => setLaybyDueDate(e.target.value)}
                  defaultValue={new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0]}
                  style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-default)', borderRadius: 9, padding: '10px 13px', fontSize: 14, color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 6, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Notes (optional)</label>
                <input type="text" value={laybyNotes} onChange={e => setLaybyNotes(e.target.value)}
                  placeholder="Customer notes…"
                  style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-default)', borderRadius: 9, padding: '10px 13px', fontSize: 14, color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box' }} />
              </div>
              <LaybyDeposit d={layby} />
            </div>
            <div style={{ padding: '14px 22px', borderTop: '1px solid var(--border-subtle)', display: 'flex', gap: 10 }}>
              <button onClick={() => setShowLaybyModal(false)} style={{ flex: 1, padding: '11px', borderRadius: 10, border: '1px solid var(--border-default)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Cancel</button>
              <button onClick={saveLayby} disabled={laybyLoading || !customer}
                style={{ flex: 2, padding: '11px', borderRadius: 10, border: 'none', background: customer ? 'var(--violet)' : 'var(--bg-elevated)', color: customer ? '#fff' : 'var(--text-tertiary)', fontSize: 13, fontWeight: 700, cursor: (laybyLoading || !customer) ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}>
                {laybyLoading ? 'Saving…' : '🛍️ Save Layby'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Missed sale modal */}
      {showMissedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="rounded-2xl w-full max-w-sm overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Log Missed Sale</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>Record what a customer asked for that you didn't stock</p>
            </div>
            <div className="px-6 py-5 space-y-3">
              <input value={missedName} onChange={e => setMissedName(e.target.value)}
                className="w-full rounded-xl px-4 py-2.5 text-sm outline-none" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                placeholder="Product name e.g. Oat Milk 1L" autoFocus />
              <div>
                <label className="text-xs mb-1 block" style={{ color: 'var(--text-tertiary)' }}>Qty wanted</label>
                <input type="number" min="1" value={missedQty} onChange={e => setMissedQty(e.target.value)}
                  className="w-full rounded-xl px-4 py-2.5 text-sm outline-none" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }} />
              </div>
              <input value={missedNote} onChange={e => setMissedNote(e.target.value)}
                className="w-full rounded-xl px-4 py-2.5 text-sm outline-none" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                placeholder="Customer note (optional)" />
            </div>
            <div className="px-6 pb-5 flex gap-2">
              <button onClick={() => { setShowMissedModal(false); setMissedName(''); setMissedQty('1'); setMissedNote(''); }}
                className="flex-1 py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)', background: 'var(--bg-input)' }}>Cancel</button>
              <button disabled={savingMissed || !missedName.trim()}
                onClick={async () => {
                  if (!businessId || !missedName.trim()) return;
                  setSavingMissed(true);
                  try {
                    await terminalActions.recordMissedDemand({ business_id: businessId, product_name: missedName.trim(),
                        estimated_quantity_wanted: parseInt(missedQty) || 1, customer_note: missedNote || undefined, logged_by: 'pos_terminal' });
                    setShowMissedModal(false);
                    setMissedName(''); setMissedQty('1'); setMissedNote('');
                  } finally { setSavingMissed(false); }
                }}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-40" style={{ background: '#F59E0B', color: 'var(--bg-base)' }}>
                {savingMissed ? 'Saving…' : 'Log it'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom item / Note modal */}
      {showCustomItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--bg-ghost)' }}>
          <div className="rounded-2xl w-full max-w-sm overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                {customItemForm.isNote ? 'Add Note to Cart' : 'Custom Item'}
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
                {customItemForm.isNote ? 'Non-priced note — appears on receipt' : 'One-time item, not saved to products'}
              </p>
            </div>
            <div className="px-6 py-5 space-y-3">
              <div>
                <label className="text-xs mb-1 block" style={{ color: 'var(--text-tertiary)' }}>{customItemForm.isNote ? 'Note text' : 'Description'}</label>
                <input value={customItemForm.desc} onChange={e => setCustomItemForm(f => ({ ...f, desc: e.target.value }))}
                  className="w-full rounded-xl px-4 py-2.5 text-sm outline-none" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                  placeholder={customItemForm.isNote ? 'e.g. Gift wrap requested' : 'e.g. Custom engraving'} autoFocus />
              </div>
              {!customItemForm.isNote && (
                <>
                  <div className="flex gap-3">
                    <div className="flex-1">
                      <label className="text-xs mb-1 block" style={{ color: 'var(--text-tertiary)' }}>Price (A$)</label>
                      <input type="number" min="0" step="0.01" value={customItemForm.price}
                        onChange={e => setCustomItemForm(f => ({ ...f, price: e.target.value }))}
                        className="w-full rounded-xl px-4 py-2.5 text-sm outline-none" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }} />
                    </div>
                    <div className="w-20">
                      <label className="text-xs mb-1 block" style={{ color: 'var(--text-tertiary)' }}>Qty</label>
                      <input type="number" min="1" value={customItemForm.qty}
                        onChange={e => setCustomItemForm(f => ({ ...f, qty: e.target.value }))}
                        className="w-full rounded-xl px-4 py-2.5 text-sm outline-none" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }} />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={customItemForm.taxable}
                      onChange={e => setCustomItemForm(f => ({ ...f, taxable: e.target.checked }))}
                      className="w-4 h-4 accent-gray-900" />
                    <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>GST inclusive (10%)</span>
                  </label>
                </>
              )}
            </div>
            <div className="px-6 pb-5 flex gap-2">
              <button onClick={() => { setShowCustomItem(false); setCustomItemForm({ desc: '', price: '', qty: '1', taxable: true, isNote: false }); }}
                className="flex-1 py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)', background: 'var(--bg-input)' }}>Cancel</button>
              <button onClick={addCustomItemToCart}
                disabled={!customItemForm.desc.trim() || (!customItemForm.isNote && !customItemForm.price)}
                className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-40" style={{ background: 'var(--violet)' }}>
                Add to cart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Price check overlay */}
      {priceCheckProd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--bg-ghost)' }}>
          <div className="rounded-2xl w-full max-w-xs overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-4 text-center" style={{ background: 'var(--violet-dim)', borderBottom: '1px solid rgba(0,106,255,0.10)' }}>
              <p className="text-xs font-medium uppercase tracking-wider mb-1" style={{ color: 'var(--violet)' }}>Price Check</p>
              <h2 className="text-lg font-bold text-gray-900">{priceCheckProd.name}</h2>
              {priceCheckProd.pos_categories && <p className="text-sm text-gray-500">{priceCheckProd.pos_categories.name}</p>}
            </div>
            <div className="px-6 py-5 text-center">
              <p className="text-4xl font-bold mb-1" style={{ fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-primary)' }}>A${priceCheckProd.price.toFixed(2)}</p>
              <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>Includes GST: A${(priceCheckProd.price - priceCheckProd.price / 1.1).toFixed(2)}</p>
              {isSoldOut(priceCheckProd) ? (
                <p className="mt-3 text-sm font-medium" style={{ color: 'var(--destructive)' }}>Sold out</p>
              ) : isStockTracked(priceCheckProd) && (
                <p className="mt-3 text-sm font-medium" style={{ color: priceCheckProd.stock_quantity <= 0 ? 'var(--destructive)' : priceCheckProd.stock_quantity <= priceCheckProd.low_stock_threshold ? '#F59E0B' : 'var(--success)' }}>
                  {priceCheckProd.stock_quantity <= 0 ? 'Out of stock' : `${priceCheckProd.stock_quantity} in stock`}
                </p>
              )}
            </div>
            <div className="px-6 pb-5 flex gap-2">
              <button onClick={() => setPriceCheckProd(null)}
                className="flex-1 py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)', background: 'var(--bg-input)' }}>Close</button>
              <button onClick={() => { checkAndAddToCart(priceCheckProd); setPriceCheckProd(null); setPriceCheckMode(false); }}
                disabled={isSoldOut(priceCheckProd) || (isStockTracked(priceCheckProd) && priceCheckProd.stock_quantity <= 0)}
                className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-40" style={{ background: 'var(--violet)' }}>
                Add to cart
              </button>
            </div>
          </div>
        </div>
      )}

      <OpenBillsSheet bills={bills} businessName={businessName} canVoid={canVoid} cartCount={cart.length} extras={lines => day.linesFor(lines.map(l => ({ total: l.line_total, gstFree: l.tax_rate === 0 }))).map(l => ({ label: l.name, amount: l.amount }))} onChoose={takeOrderFor} onPay={payBill} onRepeat={repeatRound} />
      <SeatAndCourse bills={bills} line={bills.lineAt === null ? undefined : cart[bills.lineAt]} onSet={o => { const at = bills.lineAt; setCart(c => c.map((l, i) => i === at ? { ...l, ...o } : l)); }} />
      {/* Split Bill modal */}
      {showSplitModal && (
        <SplitModal
          saleId={splitSaleId ?? ''}
          saleTotal={+(total - alreadyPaid(billOf(cart))).toFixed(2)}
          saleTax={+((total / 11)).toFixed(2)}
          cartItems={[...cart, ...dayCart].map(i => ({ id: i.product.id, product_name: i.label ?? i.product.name, quantity: i.qty, unit_price: i.unitPrice, line_total: +(i.unitPrice * i.qty * (1 - (i.discount_percent ?? 0) / 100)).toFixed(2) }))}
          tips={tips.on}
          onSaved={() => { setShowSplitModal(false); setCart([]); }}
          house={house}
          onPay={(shares, token) => { accountTokenRef.current = token ?? null; splitRef.current = [...paidBefore(), ...shares]; setShowSplitModal(false); processSale(); }}
          onClose={() => setShowSplitModal(false)}
        />
      )}

      {/* ── Weight entry modal ─────────────────────────────────────── */}
      {weightModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'var(--bg-ghost)' }}>
          <div style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', borderRadius: 20, padding: '28px 28px 24px', width: '100%', maxWidth: 360, boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                ⚖️ Enter weight
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                {weightModal.product.name} — ${weightModal.product.price_per_kg?.toFixed(2)}/kg
              </div>
            </div>
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg-base)', border: '1px solid var(--border-default)', borderRadius: 12, padding: '12px 16px' }}>
                <input
                  autoFocus
                  type="number"
                  min="0"
                  step="0.001"
                  placeholder="0.000"
                  value={weightInput}
                  onChange={e => setWeightInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      const kg = parseFloat(weightInput)
                      if (!kg || kg <= 0) return
                      const pricePerKg = weightModal.product.price_per_kg ?? 0
                      const totalPrice = Math.round(kg * pricePerKg * 100) / 100
                      const label = `${weightModal.product.name} · ${kg.toFixed(3)}kg`
                      addToCartDirect({ ...weightModal.product, price: totalPrice }, 1, undefined, label)
                      setWeightModal(null)
                      setWeightInput('')
                    }
                    if (e.key === 'Escape') { setWeightModal(null); setWeightInput('') }
                  }}
                  style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', fontSize: 24, fontWeight: 700, color: 'var(--text-primary)', fontFamily: "'JetBrains Mono',monospace" }}
                />
                <span style={{ fontSize: 16, color: 'var(--text-secondary)', fontWeight: 600 }}>kg</span>
              </div>
              {weightInput && parseFloat(weightInput) > 0 && weightModal.product.price_per_kg && (
                <div style={{ marginTop: 10, fontSize: 15, fontWeight: 700, color: 'var(--success)', textAlign: 'center' }}>
                  = ${(parseFloat(weightInput) * weightModal.product.price_per_kg).toFixed(2)}
                </div>
              )}
            </div>
            {/* Numpad for quick entry */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 16 }}>
              {['1','2','3','4','5','6','7','8','9','.','0','⌫'].map(k => (
                <button key={k} onClick={() => {
                  if (k === '⌫') { setWeightInput(w => w.slice(0, -1)) }
                  else if (k === '.' && weightInput.includes('.')) return
                  else setWeightInput(w => w + k)
                }}
                style={{ padding: '14px 0', borderRadius: 10, border: '1px solid var(--border-default)', background: k === '⌫' ? 'var(--destructive-bg)' : 'var(--bg-base)', color: k === '⌫' ? 'var(--destructive)' : 'var(--text-primary)', fontSize: 18, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                  {k}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => { setWeightModal(null); setWeightInput('') }}
                style={{ flex: 1, padding: '11px 0', borderRadius: 10, border: '1px solid var(--border-default)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                Cancel
              </button>
              <button onClick={() => {
                const kg = parseFloat(weightInput)
                if (!kg || kg <= 0) return
                const pricePerKg = weightModal.product.price_per_kg ?? 0
                const totalPrice = Math.round(kg * pricePerKg * 100) / 100
                const label = `${weightModal.product.name} · ${kg.toFixed(3)}kg`
                addToCartDirect({ ...weightModal.product, price: totalPrice }, 1, undefined, label)
                setWeightModal(null)
                setWeightInput('')
              }}
              disabled={!weightInput || parseFloat(weightInput) <= 0}
              style={{ flex: 2, padding: '11px 0', borderRadius: 10, border: 'none', background: 'var(--gradient-aria)', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', opacity: (!weightInput || parseFloat(weightInput) <= 0) ? 0.4 : 1 }}>
                Add to cart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Pharmacist consultation prompt (pharmacy) ────────────────── */}
      {pharmPrompt && (
        <div style={{ position:'fixed', inset:0, zIndex:60, display:'flex', alignItems:'center', justifyContent:'center', padding:16, background:'rgba(8,6,16,0.92)' }}>
          <div style={{ background:'var(--bg-elevated)', border:'1px solid rgba(255,22,0,0.18)', borderRadius:20, padding:'28px 28px 24px', width:'100%', maxWidth:400, boxShadow:'0 24px 48px rgba(0,0,0,0.6)' }}>
            <div style={{ fontSize:24, textAlign:'center', marginBottom:12 }}>💊</div>
            <div style={{ fontSize:17, fontWeight:800, color:'var(--text-primary)', marginBottom:8, textAlign:'center' }}>
              Pharmacist consultation required
            </div>
            <div style={{ background:'var(--destructive-bg)', border:'1px solid rgba(255,22,0,0.12)', borderRadius:10, padding:'12px 16px', marginBottom:20 }}>
              <div style={{ fontSize:14, fontWeight:700, color:'var(--destructive)', marginBottom:4 }}>
                {pharmPrompt.product.schedule_level} — {pharmPrompt.product.name}
              </div>
              <div style={{ fontSize:12, color:'var(--text-secondary)' }}>
                {pharmPrompt.product.requires_script
                  ? 'This item requires a valid prescription. Verify script before proceeding.'
                  : 'This is a Schedule drug. A pharmacist must counsel the customer before dispensing.'}
              </div>
            </div>
            <div style={{ marginBottom:16 }}>
              <label style={{ display:'flex', alignItems:'flex-start', gap:10, cursor:'pointer' }}>
                <input type="checkbox" checked={pharmConfirmed} onChange={e=>setPharmConfirmed(e.target.checked)}
                  style={{ marginTop:2, flexShrink:0 }} />
                <span style={{ fontSize:13, color:'var(--text-secondary)', lineHeight:1.5 }}>
                  I confirm a pharmacist has {pharmPrompt.product.requires_script ? 'verified the prescription and ' : ''}counselled the customer about this medication.
                </span>
              </label>
            </div>
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => { setPharmPrompt(null); setPharmConfirmed(false) }}
                style={{ flex:1, padding:'11px 0', borderRadius:10, border:'1px solid var(--border-default)', background:'transparent', color:'var(--text-secondary)', fontSize:14, fontWeight:600, cursor:'pointer', fontFamily:'inherit' }}>
                Cancel
              </button>
              <button disabled={!pharmConfirmed} onClick={() => {
                  addToCartDirect(pharmPrompt.product, 1);
                  setPharmPrompt(null); setPharmConfirmed(false);
                }}
                style={{ flex:2, padding:'11px 0', borderRadius:10, border:'none', background:pharmConfirmed?'var(--destructive)':'rgba(255,22,0,0.12)', color:'#fff', fontSize:14, fontWeight:700, cursor:pharmConfirmed?'pointer':'not-allowed', fontFamily:'inherit', opacity:pharmConfirmed?1:0.5 }}>
                Confirm & add to sale
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Serial number / IMEI prompt ──────────────────────────────── */}
      {serialPrompt && (
        <div style={{ position:'fixed', inset:0, zIndex:60, display:'flex', alignItems:'center', justifyContent:'center', padding:16, background:'var(--bg-elevated)' }}>
          <div style={{ background:'var(--bg-elevated)', border:'1px solid var(--border-default)', borderRadius:20, padding:'28px 28px 24px', width:'100%', maxWidth:360, boxShadow:'0 24px 48px rgba(0,0,0,0.6)' }}>
            <div style={{ marginBottom:20 }}>
              <div style={{ fontSize:18, fontWeight:700, color:'var(--text-primary)', marginBottom:4 }}>🔢 Serial / IMEI</div>
              <div style={{ fontSize:13, color:'var(--text-secondary)' }}>{serialPrompt.product.name}</div>
            </div>
            <input
              autoFocus
              type="text"
              placeholder="Scan barcode or type serial number"
              value={serialInput}
              onChange={e => setSerialInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && serialInput.trim()) {
                  addToCartDirect({ ...serialPrompt.product }, 1, undefined, `${serialPrompt.product.name} · S/N: ${serialInput.trim()}`);
                  setSerialPrompt(null); setSerialInput('');
                }
                if (e.key === 'Escape') { setSerialPrompt(null); setSerialInput(''); }
              }}
              style={{ width:'100%', padding:'12px 16px', borderRadius:10, border:'1px solid var(--border-default)', background:'var(--bg-base)', color:'var(--text-primary)', fontSize:15, fontFamily:'inherit', outline:'none', boxSizing:'border-box', marginBottom:16 }}
            />
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => { setSerialPrompt(null); setSerialInput(''); }}
                style={{ flex:1, padding:'11px 0', borderRadius:10, border:'1px solid var(--border-default)', background:'transparent', color:'var(--text-secondary)', fontSize:14, fontWeight:600, cursor:'pointer', fontFamily:'inherit' }}>
                Cancel
              </button>
              <button onClick={() => {
                addToCartDirect({ ...serialPrompt.product }, 1, undefined, serialInput.trim() ? `${serialPrompt.product.name} · S/N: ${serialInput.trim()}` : undefined);
                setSerialPrompt(null); setSerialInput('');
              }}
              style={{ flex:2, padding:'11px 0', borderRadius:10, border:'none', background:'var(--gradient-aria)', color:'#fff', fontSize:14, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>
                {serialInput.trim() ? 'Add with serial' : 'Add without serial'}
              </button>
            </div>
            <p style={{ fontSize:11, color:'var(--text-tertiary)', textAlign:'center', marginTop:10 }}>
              Serial number is stored with the sale for warranty/returns tracking
            </p>
          </div>
        </div>
      )}

      {/* Refund modal */}
      {showRefundModal && !refundSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--bg-ghost)' }}>
          <div className="rounded-2xl w-full max-w-lg overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <div>
                <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Process Refund</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>Search by receipt number or customer name</p>
              </div>
              <button onClick={() => { setShowRefundModal(false); setRefundSale(null); setRefundSearch(''); setRefundResults([]); }}
                className="text-xl" style={{ color: 'var(--text-tertiary)' }}>×</button>
            </div>
            <div className="px-6 py-4 space-y-4 max-h-[60vh] overflow-y-auto">
                  <input value={refundSearch} onChange={e => { setRefundSearch(e.target.value); searchRefundSales(e.target.value); }}
                    className="w-full rounded-xl px-4 py-2.5 text-sm outline-none" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                    placeholder="Search receipt # or customer name…" autoFocus />
                  <div className="space-y-2">
                    {refundResults.map((sale: any) => (
                      <button key={sale.id} onClick={() => openRefund(sale)} disabled={processingRefund}
                        className="w-full flex items-center gap-3 p-3 rounded-xl text-left transition-all" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-input)' }}>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>#{sale.sale_number ?? sale.id?.slice(-6).toUpperCase()}</p>
                          <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{new Date(sale.created_at).toLocaleDateString('en-AU')} · {sale.pos_customers?.name ?? sale.customer_name ?? 'Walk-in'}</p>
                        </div>
                        <span className="font-mono font-semibold text-sm text-gray-900">A${(sale.total_amount ?? 0).toFixed(2)}</span>
                      </button>
                    ))}
                    {refundSearch.length >= 2 && refundResults.length === 0 && (
                      <p className="text-sm text-gray-400 text-center py-4">No sales found</p>
                    )}
                  </div>
            </div>
          </div>
        </div>
      )}
      {showRefundModal && refundSale && (
        <ReturnModal
          saleId={refundSale.id}
          sale={refundSale}
          saleItems={(refundSale.pos_sale_items ?? []).map((i: any) => ({ ...i, product_id: i.product_id ?? null, quantity: Number(i.quantity) || 0, returned_quantity: Number(i.returned_quantity) || 0, unit_price: Number(i.unit_price) || 0 }))}
          paymentMethod={refundSale.payment_method ?? 'card'}
          customerId={refundSale.customer_id ?? null}
          onClose={() => setRefundSale(null)}
          onSuccess={refundDone}
        />
      )}

      {/* Cashier switch modal */}
      {showCashierModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--bg-ghost)' }}>
          <div className="rounded-2xl w-full max-w-sm overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Switch Cashier</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>Current: {registerSession?.opened_by ?? 'Unknown'}</p>
            </div>
            <div className="px-6 py-5">
              <label className="text-xs mb-1.5 block" style={{ color: 'var(--text-tertiary)' }}>New cashier name</label>
              <input value={cashierName} onChange={e => setCashierName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') switchCashier(); }}
                className="w-full rounded-xl px-4 py-2.5 text-sm outline-none" style={{ border: '1px solid var(--border-default)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                placeholder="Enter name…" autoFocus />
            </div>
            <div className="px-6 pb-5 flex gap-2">
              <button onClick={() => { setShowCashierModal(false); setCashierName(''); }}
                className="flex-1 py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)', background: 'var(--bg-input)' }}>Cancel</button>
              <button onClick={switchCashier} disabled={!cashierName.trim() || switchingCashier}
                className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-40 flex items-center justify-center gap-2" style={{ background: 'var(--violet)' }}>
                {switchingCashier ? <><Spinner /> Switching…</> : 'Switch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Receipt reprint modal */}
      {reprintSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--bg-ghost)' }}>
          <div className="rounded-2xl w-full max-w-xs overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-5 py-4 flex items-center justify-between" style={{ background: 'var(--success-bg)', borderBottom: '1px solid rgba(34,197,94,0.15)' }}>
              <p className="font-semibold text-gray-900 text-sm">#{reprintSale.id.slice(-6).toUpperCase()}</p>
              <button onClick={() => setReprintSale(null)} className="text-gray-400 hover:text-gray-600">×</button>
            </div>
            <div className="px-5 py-4 font-mono text-xs space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
              <div className="flex justify-between"><span className="text-gray-400">Time</span><span>{reprintSale.time.toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })}</span></div>
              <div className="flex justify-between"><span className="text-gray-400">Items</span><span>{reprintSale.items}</span></div>
              <div className="flex justify-between font-bold text-sm text-gray-900 mt-2"><span>TOTAL</span><span>A${reprintSale.total.toFixed(2)}</span></div>
            </div>
            <div className="px-5 pb-5 flex gap-2">
              <button onClick={() => setReprintSale(null)} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-500">Close</button>
              <button onClick={() => window.print()} className="flex-1 py-2.5 rounded-xl text-sm font-medium" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>🖨️ Print</button>
            </div>
          </div>
        </div>
      )}

      {/* Product context menu */}
      {contextMenu && (
        <div className="fixed z-50" style={{ top: contextMenu.y, left: contextMenu.x }}
          onClick={() => setContextMenu(null)}>
          <div className="rounded-xl py-1 min-w-44" style={{ background: '#18271F', border: '1px solid var(--border-default)', boxShadow: '0 12px 32px rgba(0,0,0,0.6)' }}
            onClick={e => e.stopPropagation()}>
            {[
              ...(hasAvailabilityButton(contextMenu.product) ? [{
                label: isSoldOut(contextMenu.product) ? 'Mark available' : 'Mark sold out',
                action: () => { void setSoldOut(contextMenu.product, !isSoldOut(contextMenu.product)); setContextMenu(null); },
              }] : []),
              { label: 'View price & stock', action: () => { setPriceCheckProd(contextMenu.product); setContextMenu(null); } },
              // Same permission as "Override price" on a cart line. This one changes the price for every sale.
              ...(canOverridePrice ? [{ label: 'Edit price', action: async () => {
                setContextMenu(null);
                const newPrice = prompt(`New price for ${contextMenu.product.name}, for every sale from now on:`, contextMenu.product.price.toFixed(2));
                if (newPrice === null) return;
                if (!(parseFloat(newPrice) > 0)) { alert('Enter a price above $0.'); return; }
                try {
                  const r = await terminalActions.setProductPrice({ id: contextMenu.product.id, price: parseFloat(newPrice) });
                  if (!r.ok) { const d = await r.json().catch(() => ({})); showToast(d.error || 'The price was not changed.', 'error'); return; }
                  setProducts(ps => ps.map(p => p.id === contextMenu.product.id ? { ...p, price: parseFloat(newPrice) } : p));
                } catch { showToast('The price was not changed: no connection.', 'error'); }
              }}] : []),
              { label: 'Reorder product', action: () => { window.location.href = `/pos/orders?product=${contextMenu.product.id}`; setContextMenu(null); } },
              { label: 'View in products', action: () => { window.location.href = `/pos/products?q=${encodeURIComponent(contextMenu.product.name)}`; setContextMenu(null); } },
            ].map(item => (
              <button key={item.label} onClick={item.action}
                className="block w-full text-left px-4 py-2.5 text-sm transition-colors" style={{ color: 'var(--text-secondary)', minHeight: 44 }} onMouseEnter={e=>{(e.currentTarget as HTMLButtonElement).style.background='var(--bg-elevated)';}} onMouseLeave={e=>{(e.currentTarget as HTMLButtonElement).style.background='';}}>
                {item.label}
              </button>
            ))}
            <div className="my-1" style={{ borderTop: '1px solid var(--border-subtle)' }} />
            <button onClick={() => setContextMenu(null)} className="block w-full text-left px-4 py-2.5 text-xs" style={{ color: 'var(--text-tertiary)' }}>Cancel</button>
          </div>
        </div>
      )}

      {/* SCAM-FIX-1 P2 — "coached by a scammer" pause */}
      {showScamPause && (() => {
        const gcTotal = giftCardTotal(cart.map(i => ({ name: i.product.name, categoryName: i.product.pos_categories?.name ?? null, lineTotal: i.unitPrice * i.qty * (1 - (i.discount_percent ?? 0) / 100) })));
        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(8,6,16,0.92)' }} role="alertdialog" aria-labelledby="scam-pause-title">
          <div className="rounded-2xl w-full max-w-sm overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-5" style={{ background: 'var(--destructive-bg)', borderBottom: '1px solid rgba(255,22,0,0.10)' }}>
              <div className="flex items-center gap-3">
                <span className="text-3xl">📞</span>
                <div>
                  <h2 id="scam-pause-title" className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Stop — scam check</h2>
                  <p className="text-xs text-red-600 mt-0.5">A${gcTotal.toFixed(2)} of gift cards in this sale</p>
                </div>
              </div>
            </div>
            <div className="px-6 py-5">
              <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{SCAM_PAUSE_QUESTION}</p>
              <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>
                Scammers phone shops pretending to be the owner, head office, the bank or the ATO and ask staff to buy gift cards. If anyone asked you to do this by phone or message, cancel and call the owner on their usual number.
              </p>
            </div>
            <div className="px-6 pb-5 flex gap-2">
              <button
                onClick={() => { setShowScamPause(false); logScamPause({ kind: 'gift_card_sale', decision: 'cancelled', amount: gcTotal, pos_user_id: posUserId }); }}
                className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold" style={{ background: 'var(--violet)' }}>
                Yes, someone asked — stop
              </button>
              <button
                onClick={() => { scamAckRef.current = gcTotal; setShowScamPause(false); logScamPause({ kind: 'gift_card_sale', decision: 'continued', amount: gcTotal, pos_user_id: posUserId }); processSale(); }}
                className="flex-1 py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)', background: 'var(--bg-input)' }}>
                No — the customer is buying them
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Age verification modal */}
      {showAgeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(8,6,16,0.92)' }}>
          <div className="rounded-2xl w-full max-w-sm overflow-hidden" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-6 py-5" style={{ background: 'var(--destructive-bg)', borderBottom: '1px solid rgba(255,22,0,0.10)' }}>
              <div className="flex items-center gap-3">
                <span className="text-3xl">🔞</span>
                <div>
                  <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Age verification required</h2>
                  <p className="text-xs text-red-600 mt-0.5">This sale contains age-restricted items</p>
                </div>
              </div>
            </div>
            <div className="px-6 py-5">
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                You must verify the customer is <span className="font-semibold">18 years or older</span> before completing this sale.
              </p>
              <p className="text-xs text-gray-400 mt-2">Check photo ID (driver's licence, passport, or Proof of Age card).</p>
            </div>
            <div className="px-6 pb-5 flex gap-2">
              <button onClick={() => setShowAgeModal(false)}
                className="flex-1 py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)', background: 'var(--bg-input)' }}>
                Cancel sale
              </button>
              <button
                onClick={() => { setAgeVerified(true); setShowAgeModal(false); processSale(true); }}
                className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold" style={{ background: 'var(--violet)' }}>
                ✓ ID verified — complete sale
              </button>
            </div>
            <RefuseSale businessId={businessId} items={cart.filter(i => i.product.is_age_restricted).map(i => i.label ?? i.product.name)} onDone={() => setShowAgeModal(false)} />
          </div>
        </div>
      )}

      {/* Variant loading overlay */}
      {variantLoading && (
        <div className="fixed inset-0 z-40 flex items-center justify-center" style={{ background: 'rgba(8,6,16,0.5)' }}>
          <div className="rounded-xl px-6 py-4 flex items-center gap-3" style={{ background: 'var(--bg-ghost)', border: '1px solid var(--border-default)' }}>
            <Spinner /><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading options…</span>
          </div>
        </div>
      )}

      {/* Sprint H — ModifierPickerModal */}
      {modifierPicker && (
        <ModifierPickerModal
          productId={modifierPicker.product.id}
          productName={modifierPicker.product.name}
          basePrice={Number(modifierPicker.product.price) || 0}
          initialGroups={modifierPicker.prefetchedGroups}
          onCancel={() => setModifierPicker(null)}
          onNoOptions={() => {
            const p = modifierPicker.product;
            setModifierPicker(null);
            void checkAndAddToCart(p, null, true);
          }}
          onConfirm={(selections, unitPrice, notes) => {
            const line: CartItem = {
              product: modifierPicker.product,
              qty: 1,
              unitPrice,
              modifierDetails: selections.map(s => ({ id: s.modifier_id, name: s.name, price_adjustment: s.price_adjustment, modifier_group: null })),
              label: selections.length > 0 ? `${modifierPicker.product.name} · ${selections.map(s => s.name).join(', ')}` : undefined,
              ...(notes.trim() ? { item_notes: notes.trim() } : {}),
            };
            // The same drink twice is one line of two: two lines with one key could not be changed apart.
            setCart(c => c.some(i => cartKey(i) === cartKey(line) && (i.price_base ?? i.unitPrice) === unitPrice)
              ? c.map(i => cartKey(i) === cartKey(line) && (i.price_base ?? i.unitPrice) === unitPrice ? { ...i, qty: i.qty + 1 } : i) : [...c, line]);
            setModifierPicker(null);
          }}
        />
      )}

      {/* Sprint H — PriceOverrideModal */}
      {priceOverride && (
        <PriceOverrideModal
          productName={priceOverride.line.label ?? priceOverride.line.product.name}
          originalPrice={Number((priceOverride.line as unknown as Record<string, unknown>).original_unit_price ?? priceOverride.line.unitPrice) || 0}
          currentPrice={Number(priceOverride.line.unitPrice) || 0}
          canOverride={canOverridePrice}
          onCancel={() => setPriceOverride(null)}
          onConfirm={async (newPrice, reason) => {
            const idx = priceOverride.index;
            setCart(c => c.map((l, i) => i === idx ? {
              ...l,
              unitPrice: newPrice,
              ...prices.typed(),
            } : l));
            terminalActions.recordPriceOverride({
                product_id: priceOverride.line.product.id,
                product_name: priceOverride.line.label ?? priceOverride.line.product.name,
                original_unit_price: Number((priceOverride.line as unknown as Record<string, unknown>).original_unit_price ?? priceOverride.line.unitPrice) || 0,
                new_unit_price: newPrice,
                reason,
              }).catch(() => {});
            setPriceOverride(null);
          }}
        />
      )}

      {/* Sprint H — Edit notes inline prompt */}
      {editNotesState && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={() => setEditNotesState(null)}>
          <div className="bg-[#0e1612] border border-[rgba(0,106,255,0.10)] rounded-2xl p-6 w-full max-w-sm text-[#E8EDE8]" onClick={e => e.stopPropagation()}>
            <h2 className="text-base font-semibold mb-3">Special instructions</h2>
            <textarea
              autoFocus
              rows={3}
              defaultValue={editNotesState.line.item_notes ?? ''}
              ref={noteRef}
              maxLength={300}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveNote(); }}
              placeholder="No onions, well done, allergy note…"
              className="w-full bg-[var(--bg-surface)] border border-[rgba(0,106,255,0.12)] rounded-xl px-3 py-2 text-sm text-[#E8EDE8] placeholder:text-[rgba(232,237,232,0.3)]"
            />
            <div className="flex gap-2 justify-end mt-3">
              <button onClick={saveNote} className="px-4 py-2 rounded-xl text-sm border border-[rgba(0,106,255,0.12)] text-[rgba(232,237,232,0.7)]" style={{ minHeight: 44 }}>Done</button>
            </div>
          </div>
        </div>
      )}

      {/* Clock In/Out PIN modal — Sprint M */}
      {showClockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.75)' }}
          onClick={e => { if (e.target === e.currentTarget) { setShowClockModal(false); setClockPin(''); setClockResult(null); } }}>
          <div className="rounded-2xl p-6 w-full max-w-xs space-y-4" style={{ background: '#1a2420', border: '1px solid rgba(127,184,151,0.3)' }}>
            <div className="flex justify-between items-center">
              <h3 className="font-semibold text-white text-base">Clock {clockMode === 'in' ? 'In' : 'Out'}</h3>
              <button onClick={() => { setShowClockModal(false); setClockPin(''); setClockResult(null); }} className="text-sm" style={{ color: 'rgba(255,255,255,0.4)' }}>✕</button>
            </div>
            <p className="text-xs" style={{ color: 'rgba(255,255,255,0.5)' }}>Enter your staff PIN</p>
            <input
              type="password" inputMode="numeric" maxLength={8}
              value={clockPin} onChange={e => setClockPin(e.target.value.replace(/\D/g, ''))}
              onKeyDown={e => { if (e.key === 'Enter') submitClock(); }}
              placeholder="••••" autoFocus
              className="w-full px-4 py-3 rounded-xl text-center text-2xl font-mono outline-none tracking-widest"
              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff' }}
            />
            {clockResult && (
              <div className="text-sm text-center rounded-xl px-4 py-2.5"
                style={{ background: clockResult.toLowerCase().includes('error') || clockResult.toLowerCase().includes('invalid') ? 'rgba(239,68,68,0.1)' : 'rgba(34,197,94,0.1)', color: clockResult.toLowerCase().includes('error') || clockResult.toLowerCase().includes('invalid') ? '#fca5a5' : '#86efac' }}>
                {clockResult}
              </div>
            )}
            <button onClick={submitClock} disabled={!clockPin || clockLoading}
              className="w-full py-3 rounded-xl text-sm font-medium text-white transition-opacity disabled:opacity-40"
              style={{ background: clockMode === 'in' ? '#2D5240' : 'rgba(239,68,68,0.4)' }}>
              {clockLoading ? 'Processing…' : `Clock ${clockMode === 'in' ? 'In' : 'Out'}`}
            </button>
          </div>
        </div>
      )}

      {/* Simple price variant picker */}
      {simplePriceModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div className="rounded-2xl w-full max-w-sm overflow-hidden" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)', boxShadow: '0 24px 48px rgba(0,0,0,0.6)' }}>
            <div className="px-5 py-4" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <h2 className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{simplePriceModal.product.name}</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>Select a size or price</p>
            </div>
            <div className="px-5 py-3 flex flex-col gap-2 max-h-72 overflow-y-auto">
              {simplePriceModal.variants.map(v => (
                <button key={v.id} onClick={() => addVariantToCart(simplePriceModal.product, v)}
                  className="flex items-center justify-between px-4 py-3 rounded-xl text-sm font-medium transition-colors"
                  style={{ background: 'var(--bg-input)', border: '1px solid var(--border-default)', color: 'var(--text-primary)', cursor: 'pointer' }}>
                  <span>{v.name}</span>
                  <span style={{ fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-secondary)' }}>
                    {v.price != null ? `A$${Number(v.price).toFixed(2)}` : `A$${Number(simplePriceModal.product.price).toFixed(2)}`}
                  </span>
                </button>
              ))}
            </div>
            <div className="px-5 pb-4 pt-2">
              <button onClick={() => setSimplePriceModal(null)}
                className="w-full py-2.5 rounded-xl text-sm" style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)', background: 'var(--bg-input)', cursor: 'pointer' }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ask Aria FAB — bottom-right corner */}
      <Link href="/pos/ask" data-tab={mobileTab} className="ask-aria-fab pos-term-askfab" aria-label="Ask Aria">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3z"/>
        </svg>
      </Link>

      {/* Scan-and-Go: redeem a customer's self-checkout cart */}
      <button onClick={() => setScanGoOpen(true)} title="Scan customer cart" aria-label="Scan customer cart" data-tab={mobileTab} className="pos-term-scango"
        style={{ position: 'fixed', bottom: 18, left: 18, zIndex: 50, height: 44, padding: '0 16px', borderRadius: 12, border: '1px solid rgba(127,184,151,0.45)', background: '#2D5240', color: '#7FB897', fontSize: 13, fontWeight: 800, cursor: 'pointer', boxShadow: '0 4px 14px rgba(0,0,0,0.35)' }}>{/* FIX-ROUND-5 P6 (N20) — design palette (forest + sage), was lime */}
        🛒 Scan customer cart
      </button>
      <ScanGoRedeemModal
        open={scanGoOpen}
        onClose={() => setScanGoOpen(false)}
        onRedeemed={async ({ token, items, idConfirmed }) => {
          for (const it of items) {
            const p = products.find(pp => pp.id === it.product_id);
            if (p) addToCartDirect(p, it.qty);
          }
          try {
            await terminalActions.completeScanAndGo({ token, id_confirmed: idConfirmed });
          } catch (e) { console.error('[non-fatal]', e) }
        }}
      />

      {/* Bundle choice modal — agent-suggested bundle deal */}
      {bundleModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)' }}
          onClick={() => setBundleModal(null)}>
          <div style={{ background: '#1D2E25', border: '1px solid rgba(127,184,151,0.25)', borderRadius: 18, padding: '28px 24px', maxWidth: 360, width: '90%', boxShadow: '0 24px 64px rgba(0,0,0,0.5)' }}
            onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 10, color: '#7FB897', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10 }}>Aria Bundle Deal</div>
            <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>{bundleModal.product.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 20 }}>
              Often bought with <strong style={{ color: 'var(--text-primary)' }}>{bundleModal.bundleProduct.name}</strong>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                onClick={() => {
                  addToCartDirect(bundleModal.product, 1);
                  addToCartDirect({ ...bundleModal.bundleProduct, price: bundleModal.bundlePrice - bundleModal.product.price }, 1);
                  setBundleModal(null);
                }}
                style={{ padding: '14px 16px', borderRadius: 12, border: '2px solid #7FB897', background: 'rgba(127,184,151,0.1)', color: '#7FB897', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Bundle with {bundleModal.bundleProduct.name}</span>
                <span style={{ fontFamily: "'JetBrains Mono',monospace" }}>${bundleModal.bundlePrice.toFixed(2)}</span>
              </button>
              <button
                onClick={() => { addToCartDirect(bundleModal.product, 1); setBundleModal(null); }}
                style={{ padding: '12px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Add single only</span>
                <span style={{ fontFamily: "'JetBrains Mono',monospace" }}>${bundleModal.product.price.toFixed(2)}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Helpers ─────────────────────────────────────────────────── */
function Spinner() {
  return <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>;
}
function SearchIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="rgba(139,133,168,0.4)" strokeWidth={2}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>;
}
function BagOutlineIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="rgba(74,69,101,0.4)" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/></svg>;
}



