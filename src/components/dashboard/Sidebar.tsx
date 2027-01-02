'use client';
import { useRead } from '@/lib/query/use-read'
import { useMenuHidden } from '@/lib/canopy/in-window'
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { resolveIndustryConfig } from '@/lib/industry-config';
import { supabase } from '@/lib/supabase';
import { useBusinessContext } from '@/components/providers/BusinessProvider';
import { useState, useRef, useEffect } from 'react';
import { dedupeNavSections } from './sidebar-nav-dedupe';
import { planBadge } from '@/lib/plans/plan-badge';
import { useLook } from '@/lib/ui/look';
import NextNav from './next/NextNav';

/* ─── Nav item registry ─────────────────────────────────────────── */
type NavItemDef = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  section: string;
  target?: string;
  flag?: string; // SS — gates this item behind a feature_flags key (lock badge + upgrade link when plan lacks it)
  // ONBOARD-FIX-1 (feature-set confirmation) — a DIFFERENT axis from `flag`
  // above: not a paywall, an owner preference ("I don't run bookings, hide
  // it"). Same feature_flags.disabled_for_business_ids storage/semantics as
  // `flag`, deliberately kept as a separate property so this never gets
  // confused with plan-tier gating. Fully hidden when disabled, not locked.
  industryFlag?: string;
};

function SocialIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z"/>
    </svg>
  );
}
function PhoneIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <rect x="7" y="2.5" width="10" height="19" rx="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 18.5h3" />
    </svg>
  );
}
function OrdersIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25zM6.75 12h.008v.008H6.75V12zm0 3h.008v.008H6.75V15zm0 3h.008v.008H6.75V18z" />
    </svg>
  );
}
function DeliveryIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" />
    </svg>
  );
}

export const ALL_ITEMS: Record<string, NavItemDef> = {
  'reels':                       { href: '/dashboard/reels',                    label: 'Reel Studio',         icon: SocialIcon,          badge: 'NEW', section: 'Marketing'  },
  'social':                     { href: '/dashboard/social',                   label: 'Social Media',      icon: SocialIcon,         badge: 'AI',  section: 'Marketing', flag: 'social_media'    },
  'orders':                     { href: '/dashboard/orders',                   label: 'Weekly Orders',     icon: OrdersIcon,         badge: 'AI',  section: 'Operations', flag: 'weekly_orders'   },
  'delivery':                   { href: '/dashboard/delivery',                 label: 'Delivery platforms', icon: DeliveryIcon,       section: 'Operations'   },
  'parcel-tracking':            { href: '/dashboard/parcel-tracking',           label: 'Parcel tracking',    icon: TruckOutlineIcon,               section: 'Operations'   },
  'cash-up':                    { href: '/dashboard/cash-up',                  label: 'Daily cash-up',      icon: GridIcon,           section: 'Operations'   },
  'stocktake':                  { href: '/dashboard/stocktake',                label: 'Stocktake',          icon: GridIcon,           section: 'Operations'   },
  'supplier-import':            { href: '/dashboard/supplier-import',          label: 'Supplier price import', icon: GridIcon,       section: 'Operations'   },
  'customers':                  { href: '/dashboard/customers',                label: 'Customers',          icon: UsersIcon,          section: 'Overview'     },
  'customer-tabs':              { href: '/dashboard/customer-tabs',            label: 'Customer tabs',      icon: UsersIcon,          section: 'Overview'     },
  'locations':                  { href: '/dashboard/locations',                label: 'Locations',          icon: GridIcon,           section: 'Overview'     },
  'pos-online':                 { href: '/dashboard/pos/online',               label: 'Online ordering',    icon: DeliveryIcon,       badge: 'AI',  section: 'Operations', industryFlag: 'nav_ordering'   },
  'dashboard':                  { href: '/dashboard',                          label: 'Dashboard',         icon: GridIcon,           section: 'Overview'     },
  'custom-features':            { href: '/dashboard/custom-features',          label: 'Custom features',   icon: SparklesIcon,       badge: 'New', section: 'Overview', flag: 'custom_features' },
  'staff':                      { href: '/dashboard/staff',                    label: 'Team',              icon: TeamIcon,           section: 'Overview'     },
  'pos':                        { href: '/pos',                                label: 'AriaPOS',           icon: RegisterIcon,       badge: 'New', section: 'Modules', target: '_blank' },
  'winback':                    { href: '/dashboard/winback',                  label: 'Customer winback',  icon: UsersIcon,          section: 'Revenue'      },
  // FIX-MOBILE-2 — was '/dashboard/churn#slow-day' (no such anchor existed, so it opened Churn at the top).
  // The dedicated Slow day filler page exists and is where page-insight's slow-day card already links.
  'slow-day':                   { href: '/dashboard/slow-day',                 label: 'Slow day filler',   icon: DollarIcon,         badge: '⚡', section: 'Revenue' },
  'reviews':                    { href: '/dashboard/reviews',                  label: 'Reviews',           icon: StarIcon,           section: 'Reputation', industryFlag: 'nav_reviews'   },
  'seo':                        { href: '/dashboard/seo',                      label: 'SEO',               icon: GlobeIcon,          badge: 'AI', section: 'Reputation' },
  'profit-leaks':               { href: '/dashboard/profit-leaks',             label: 'Profit leaks',      icon: AlertIcon,          section: 'Intelligence' },
  'cash-flow':                  { href: '/dashboard/cash-flow',               label: 'Cash flow',         icon: TrendingUpIcon,     section: 'Intelligence' },
  'finance':                    { href: '/dashboard/finance',                 label: 'Finance (P&L)',     icon: DollarIcon,         section: 'Intelligence' },
  'competitors':                { href: '/dashboard/competitors',              label: 'Competitor watch',  icon: SearchIcon,         section: 'Reputation', flag: 'competitor_analysis'   },
  'suppliers':                  { href: '/dashboard/suppliers',                label: 'Supplier prices',   icon: SearchIcon,         section: 'Inventory'    },
  'churn':                      { href: '/dashboard/churn',                    label: 'Churn prevention',  icon: TrendingDownIcon,   section: 'Intelligence' },
  'invoices':                   { href: '/dashboard/invoices',                 label: 'Invoices',          icon: FileTextIcon,       badge: 'AI', section: 'Revenue' },
  'customer-app':               { href: '/dashboard/customer-app',             label: 'Customer app',      icon: GridIcon,           section: 'Revenue' },
  'gift-cards':                 { href: '/dashboard/gift-cards',               label: 'Gift cards',        icon: CreditCardIcon,     section: 'Revenue' },
  'xero':                       { href: '/dashboard/xero',                     label: 'Xero sync',         icon: FileTextIcon,       section: 'Revenue' },
  'wholesale':                  { href: '/dashboard/wholesale',                label: 'Wholesale orders',  icon: ClipboardIcon,      badge: 'AI', section: 'Revenue', industryFlag: 'nav_wholesale' },
  'bookings':                   { href: '/dashboard/bookings',                 label: 'Bookings + sales',  icon: CalendarIcon,       section: 'Revenue', industryFlag: 'nav_bookings'      },
  'quote-builder':              { href: '/dashboard/quote-builder',            label: 'Quote builder',     icon: FileTextIcon,       section: 'Pro tools'    },
  'compliance':                 { href: '/dashboard/compliance',               label: 'Compliance',        icon: CheckSquareIcon,    section: 'Pro tools', industryFlag: 'nav_compliance'    },
  'website-chat':               { href: '/dashboard/website-chat',             label: 'Website chat',      icon: GlobeIcon,          badge: 'New', section: 'Modules' },
  'receipt-scan':               { href: '/dashboard/receipt-scan',             label: 'Receipt scan',      icon: CameraIcon,         badge: 'New', section: 'Modules' },
  'reorder':                    { href: '/dashboard/reorder',                  label: 'Smart reorder',     icon: TruckIcon,          badge: 'AI',  section: 'Intelligence', industryFlag: 'nav_reorder' },
  'recipes':                    { href: '/dashboard/recipes',                  label: 'Recipes & training', icon: GridIcon,            section: 'Pro tools'    },
  'variance':                   { href: '/dashboard/variance',                 label: 'Variance & shrinkage', icon: AlertTriangleIcon, badge: 'AI', section: 'Intelligence' },
  'missed-demand':              { href: '/dashboard/missed-demand',            label: 'Missed demand',     icon: ShoppingBagIcon,    badge: 'New', section: 'Intelligence' },
  'intelligence':               { href: '/dashboard/intelligence',             label: 'Intelligence centre', icon: BrainIcon,          section: 'Intelligence' },
  'autopilot':                  { href: '/dashboard/autopilot',                label: 'Autopilot',           icon: BrainIcon,          badge: '⚡', section: 'Intelligence' },
  'agents':                     { href: '/dashboard/agents',                   label: 'Revenue Council',     icon: BrainIcon,          badge: 'AI',  section: 'Intelligence' },
  'social-calendar':            { href: '/dashboard/social/calendar',          label: 'Post Calendar',       icon: CalendarIcon,       section: 'Marketing'    },
  'visa/clients':               { href: '/visa/clients',                       label: 'Clients',           icon: UsersIcon,          section: 'VisaAI'       },
  'visa/applications':          { href: '/visa/applications',                  label: 'Applications',      icon: FileTextIcon,       section: 'VisaAI'       },
  'visa/documents':             { href: '/visa/documents',                     label: 'Documents',         icon: FolderIcon,         section: 'VisaAI'       },
  'visa/alerts':                { href: '/visa/alerts',                        label: 'Alerts',            icon: AlertIcon,          section: 'VisaAI'       },
  'visa/news':                  { href: '/visa/news',                          label: 'News',              icon: NewsIcon,           section: 'VisaAI'       },
  'visa/ask':                   { href: '/visa/ask',                           label: 'Ask VisaAI',        icon: ChatIcon,           badge: 'AI', section: 'VisaAI' },
  'warehouse/inbound':          { href: '/dashboard/warehouse/inbound',        label: 'Inbound GRN',       icon: InboxIcon,          section: 'Warehouse'    },
  'warehouse/stock':            { href: '/dashboard/warehouse/stock',          label: 'Stock overview',    icon: BoxIcon,            section: 'Warehouse'    },
  'warehouse/locations':        { href: '/dashboard/warehouse/locations',      label: 'Bin locations',     icon: MapPinIcon,         section: 'Warehouse'    },
  'warehouse/purchase-orders':  { href: '/dashboard/warehouse/purchase-orders',label: 'Purchase orders',   icon: ClipboardIcon,      badge: 'AI', section: 'Warehouse' },
  'warehouse/cycle-count':      { href: '/dashboard/warehouse/cycle-count',    label: 'Cycle count',       icon: ScanIcon,           badge: 'AI', section: 'Warehouse' },
  'warehouse/lots':             { href: '/dashboard/warehouse/lots',           label: 'Lots & batches',    icon: TagIcon,            section: 'Warehouse'    },
  'warehouse/suppliers':        { href: '/dashboard/warehouse/suppliers',      label: 'Suppliers',         icon: BuildingIcon,       section: 'Warehouse'    },
  'warehouse/transfers':        { href: '/dashboard/warehouse/transfers',      label: 'Transfers',         icon: ArrowsIcon,         section: 'Warehouse'    },
  'warehouse/analytics':        { href: '/dashboard/warehouse/analytics',      label: 'Analytics',         icon: TrendingUpIcon,     badge: 'AI',  section: 'Warehouse' },
  'warehouse/health':           { href: '/dashboard/warehouse/health',         label: 'Health score',      icon: HeartIcon,          badge: 'AI',  section: 'Warehouse' },
  'warehouse/abc':              { href: '/dashboard/warehouse/abc',            label: 'ABC analysis',      icon: BarChartIcon,       badge: 'AI',  section: 'Warehouse' },
  'warehouse/picking':          { href: '/dashboard/warehouse/picking',        label: 'Pick lists',        icon: ClipboardCheckIcon, badge: 'AI',  section: 'Warehouse' },
  'warehouse/despatch':         { href: '/dashboard/warehouse/despatch',       label: 'Despatch',          icon: TruckOutlineIcon,                 section: 'Warehouse' },
  'warehouse/returns':          { href: '/dashboard/warehouse/returns',        label: 'Returns (RMA)',     icon: ReturnIcon,                       section: 'Warehouse' },
  'warehouse/bom':              { href: '/dashboard/warehouse/bom',            label: 'Bills of materials',icon: LayersIcon,                       section: 'Warehouse' },
  'warehouse/assembly':         { href: '/dashboard/warehouse/assembly',       label: 'Assembly orders',   icon: BuildIcon,                        section: 'Warehouse' },
  'warehouse/quarantine':       { href: '/dashboard/warehouse/quarantine',     label: 'Quarantine',        icon: ShieldIcon,                       section: 'Warehouse' },
  'warehouse/landed-costs':     { href: '/dashboard/warehouse/landed-costs',   label: 'Landed costs',      icon: ReceiptIcon,                      section: 'Warehouse' },
  'warehouse/lpn':              { href: '/dashboard/warehouse/lpn',            label: 'Pallet tracking',   icon: PackageIcon,                      section: 'Warehouse' },
  'warehouse/serials':          { href: '/dashboard/warehouse/serials',        label: 'Serial numbers',    icon: BarcodeIcon,                      section: 'Warehouse' },
  'warehouse/uom':              { href: '/dashboard/warehouse/uom',            label: 'Units of measure',  icon: ScaleIcon,                        section: 'Warehouse' },
  'warehouse/full-stocktake':   { href: '/dashboard/warehouse/full-stocktake', label: 'Full stocktake',    icon: ArchiveIcon,                      section: 'Warehouse' },
  'warehouse/valuation':        { href: '/dashboard/warehouse/valuation',      label: 'Stock valuation',   icon: CurrencyDollarIcon, badge: 'AI',  section: 'Warehouse' },
  // ── Sprint AN-AR additions ─────────────────────────────────────
  'studio':          { href: '/dashboard/studio',         label: 'Aria Studio',      icon: SparklesIcon,   badge: 'AI',  section: 'Marketing'  },
  'marketing':       { href: '/dashboard/marketing',      label: 'Campaigns',        icon: SocialIcon,     badge: 'AI',  section: 'Marketing'  },
  'shift-reports':   { href: '/dashboard/shift-reports',  label: 'Shift Reports',    icon: FileTextIcon,   section: 'Operations'  },
  'audit-checks':    { href: '/dashboard/audit-checks',   label: 'Audit Checks',     icon: CheckSquareIcon, section: 'Operations' },
  'weekly-reports':  { href: '/dashboard/weekly-reports', label: 'Weekly Reports',   icon: TrendingUpIcon, badge: 'AI',  section: 'Operations' },
  'price-tickets':   { href: '/dashboard/price-tickets',  label: 'Price Tickets',    icon: TagIcon,        badge: 'AI',  section: 'Operations' },
'timed-prices':   { href: '/dashboard/timed-prices',  label: 'Timed Prices',     icon: TagIcon,        section: 'Operations' },
  'bas':           { href: '/dashboard/bas',           label: 'Tax & BAS',        icon: ReceiptIcon,    badge: 'AI',  section: 'Operations' },
};

// Always-on sections — surfaced for EVERY business regardless of industry config,
// because these customer-facing + growth features shipped without sidebar links.
// `fresh: true` shows a "NEW" pill (built in the last 30 days).
export const ALWAYS_SECTIONS: { section: string; items: (NavItemDef & { fresh?: boolean })[] }[] = [
  {
    section: 'Customer surfaces',
    items: [
      { href: '/dashboard/inbox',                     label: 'Customer inbox',        icon: InboxIcon,       section: 'Customer surfaces', fresh: true },
      { href: '/dashboard/inbox/conversations',       label: 'Messages',              icon: ChatIcon,        section: 'Customer surfaces', fresh: true }, // INBOX-1 — SMS · email · WhatsApp · website chat
      { href: '/dashboard/in-store',                  label: 'In-Store Kiosk',        icon: RegisterIcon,    section: 'Customer surfaces', fresh: true },
      { href: '/dashboard/community',                 label: 'Community feed',        icon: SocialIcon,      section: 'Customer surfaces', fresh: true },
      { href: '/dashboard/community/profile',         label: 'Community profile',     icon: GlobeIcon,       section: 'Customer surfaces', fresh: true },
      { href: '/dashboard/community/marketer',        label: 'Aria Marketer',         icon: SparklesIcon,    section: 'Customer surfaces', badge: 'AI', fresh: true },
      { href: '/dashboard/marketplace',               label: 'Marketplace listings',  icon: ShoppingBagIcon, section: 'Customer surfaces', fresh: true },
      { href: '/dashboard/marketplace?tab=enquiries', label: 'Marketplace enquiries', icon: ChatIcon,        section: 'Customer surfaces', fresh: true },
      { href: '/dashboard/share',                     label: 'Share with customers',  icon: GridIcon,        section: 'Customer surfaces', fresh: true },
    ],
  },
  {
    section: 'Operations',
    items: [
      // INV-NAV-FIX — the Inventory tool (stock value / valuation) shipped without a sidebar link; surface
      // it for every business. Plain href so the active-highlight matches every other nav item.
      { href: '/dashboard/inventory', label: 'Inventory', icon: BoxIcon, section: 'Operations', badge: 'New', fresh: true },
      // INV-STAFF-MGMT — owner UI to manage inventory PWA staff (pos_staff) and set PINs.
      { href: '/dashboard/staff/inventory-team', label: 'Inventory Team', icon: TeamIcon, section: 'Operations', badge: 'New', fresh: true },
    ],
  },
  {
    section: 'Growth',
    items: [
      // FEAT-186 (#38) — your shares of sales beside the tax office's published range for shops like yours.
      { href: '/dashboard/compare',         label: 'You and shops like yours', icon: TrendingUpIcon, section: 'Growth' },
      { href: '/dashboard/bundles',         label: 'Bundle builder',  icon: LayersIcon,     section: 'Growth', badge: 'AI', fresh: true },
      // TRY-OUT — a new name and price on one item for two weeks, then the profit before and after.
      { href: '/dashboard/try-outs',        label: 'Try-outs',        icon: SparklesIcon,   section: 'Growth', badge: 'New', fresh: true },
      { href: '/dashboard/dynamic-pricing', label: 'Dynamic pricing', icon: TrendingUpIcon, section: 'Growth', badge: 'AI', fresh: true },
      { href: '/dashboard/ad-network',      label: 'Ad network',      icon: DollarIcon,     section: 'Growth', fresh: true },
      { href: '/dashboard/finance',         label: 'Finance (P&L)',   icon: DollarIcon,     section: 'Growth', badge: 'New', fresh: true },
      { href: '/dashboard/parcel-tracking', label: 'Parcel tracking', icon: TruckOutlineIcon, section: 'Growth' },
    ],
  },
  {
    section: 'Settings',
    items: [
      { href: '/dashboard/settings/sharing', label: 'Accountant & partner links', icon: ShareIcon,   section: 'Settings', fresh: true },
      { href: '/dashboard/settings/reports', label: 'Scheduled Reports', icon: CalendarIcon, section: 'Settings', fresh: true },
      // PARITY-15A PHASE 4 — the AI usage page existed with no link to it from anywhere in the app.
      { href: '/dashboard/settings/ai-usage', label: 'AI usage & spend', icon: TrendingUpIcon, section: 'Settings', fresh: true },
      // PARITY-11 P1 — the connector directory: what Aria may read and do in Gmail, Calendar, Xero, Drive…
      { href: '/dashboard/settings/connections', label: 'Connections', icon: PlugIcon, section: 'Settings', fresh: true },
      // PARITY-14+15 P2 — capability switches / keep-periods / download everything, and the security check.
      { href: '/dashboard/settings/capabilities', label: 'Aria capabilities', icon: PlugIcon, section: 'Settings', fresh: true },
      // GAPS-1 (#20) — the scam check had no link anywhere.
      { href: '/dashboard/scam-check', label: 'Is this a scam?', icon: ShieldIcon, section: 'Settings', fresh: true },
      { href: '/dashboard/settings/security-check', label: 'Security check', icon: ShieldIcon, section: 'Settings', fresh: true },
      // PARITY-14+15 P3 — supplier website cart-fill helper (stops before checkout).
      { href: '/dashboard/settings/supplier-websites', label: 'Supplier websites', icon: PlugIcon, section: 'Settings', fresh: true },
      { href: '/dashboard/xero',             label: 'Xero sync',         icon: FileTextIcon, section: 'Settings' },
    ],
  },
]

const SECTION_ORDER = ['Overview', 'Customer surfaces', 'Growth', 'Marketing', 'Operations', 'Warehouse', 'Revenue', 'Reputation', 'Intelligence', 'Pro tools', 'VisaAI', 'Modules', 'Settings'];

/* ─── Component ─────────────────────────────────────────────────── */
export function Sidebar({ onNavigate }: { onNavigate?: () => void } = {}) {
  const { business: b, allBusinesses, switchBusiness, hasFlag } = useBusinessContext();
  const business = b!;
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  // Live badge counts + health score. SPEED-1 — this component is mounted twice (desktop + phone drawer), and the dashboard
  // asks for the same counts: M23, one cache answers them all, and they move after a save (an approval, a clock-in, a switch
  // turned off in Settings) instead of at the next page load. `quiet`: a menu does not need its own error message.
  const menuHidden = useMenuHidden(); // CANOPY-OS-1 — a window hides this menu, so it asks for nothing until it is opened
  const bid = menuHidden ? null : business?.id ?? null;
  const badgesR = useRead<Record<string, number>>(bid && `/api/aria/badge-counts?business_id=${bid}`, { quiet: true });
  const healthR = useRead<{ score?: number; grade?: string; insufficient_data?: boolean }>(bid && `/api/aria/business-health-quick?business_id=${bid}`, { quiet: true });
  const inboxR = useRead<{ unread_count?: number }>(bid && '/api/dashboard/inbox?filter=unread', { quiet: true });
  const badgeCounts: Record<string, number> = { ...(badgesR.data ?? {}), ...(typeof inboxR.data?.unread_count === 'number' ? { inbox: inboxR.data.unread_count } : {}) };
  const health = healthR.data?.grade ? { score: healthR.data.score as number, grade: healthR.data.grade } : null;
  // FIX-HONESTY-1 — the quick-health route now says when there is nothing to grade; the sidebar
  // says "needs data" rather than showing a grade it cannot back (it showed "A" on an empty business).
  const healthNeedsData = Boolean(healthR.data?.insufficient_data);
  const [collapsed, setCollapsed] = useState(false);
  const disabledR = useRead<{ disabled?: string[] }>(bid && '/api/features/disabled', { quiet: true });
  const disabledFeatures = new Set(Array.isArray(disabledR.data?.disabled) ? disabledR.data.disabled : []);
  const switcherRef = useRef<HTMLDivElement>(null);
  const look = useLook();
  const config = resolveIndustryConfig(business.industry, business.business_model);

  // Close switcher on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => {
    try { setCollapsed(localStorage.getItem('aria_sidebar_collapsed') === 'true'); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    try { localStorage.setItem('aria_sidebar_collapsed', String(collapsed)); } catch { /* ignore */ }
  }, [collapsed]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return;
      if (e.key === '[') setCollapsed(c => !c);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Map hrefs to badge count keys
  const BADGE_MAP: Record<string, string> = {
    '/dashboard/inbox':          'inbox',
    '/dashboard/reviews':        'reviews',
    '/dashboard/winback':        'winback',
    '/dashboard/profit-leaks':   'profit_leaks',
    '/dashboard/staff':          'staff_alerts',
    '/pos':                      'low_stock',
    '/dashboard/missed-demand':  'missed_demand',
    '/dashboard/intelligence':   'intelligence',
  };

  const HEALTH_COLOR: Record<string, string> = { A: '#1D9E75', B: '#22c55e', C: '#f59e0b', D: '#ef4444' };

  async function handleSwitch(id: string) {
    if (id === business.id) { setSwitcherOpen(false); return; }
    setSwitching(id);
    await fetch('/api/businesses/switch', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_id: id }),
    });
    await switchBusiness(id);
    setSwitching(null);
    setSwitcherOpen(false);
    router.refresh();
  }

  // Build sections from the industry's sidebar list
  const sections: Record<string, NavItemDef[]> = {};

  sections['Overview'] = [
    ALL_ITEMS['dashboard'],
    // ARIA-LIVE-1 — the day's jobs, done with Aria.
    { href: '/today', label: 'Today with Aria', icon: SparklesIcon, badge: 'New', section: 'Overview' },
    ALL_ITEMS['customers'],
    ALL_ITEMS['invoices'],
    { href: '/dashboard/ask-aria', label: 'Ask Aria', icon: ChatIcon, badge: 'AI', section: 'Overview' },
    // GAPS-1 (K11) — everything waiting on the owner, from both queues.
    { href: '/dashboard/approvals', label: 'Waiting on you', icon: CheckSquareIcon, section: 'Overview' },
    // GAPS-1 (B4) — the owner app (decisions, jobs, rules, phone tools) had no menu link at all.
    // CANOPY-MIRROR-1 — the shop's Canopy screen, live, from anywhere.
    { href: '/dashboard/watch', label: 'Watch the shop', icon: GridIcon, section: 'Overview' },
    { href: '/owner', label: 'Aria on your phone', icon: PhoneIcon, section: 'Overview' },
    { href: '/dashboard/integrations', label: 'Integrations', icon: PlugIcon, badge: business?.square_connected ? '●' : undefined, section: 'Overview' },
  ];

  for (const key of config.sidebar as readonly string[]) {
    if (key === 'dashboard') continue;
    if (key === 'pos' && business.pos_enabled === false) continue;
    const item = ALL_ITEMS[key];
    if (!item) continue;
    // ONBOARD-FIX-1 — fully hidden (not locked/upsell) when the owner turned
    // this off during onboarding's feature-set confirmation.
    if (item.industryFlag && disabledFeatures.has(item.industryFlag)) continue;
    if (!sections[item.section]) sections[item.section] = [];
    if (!sections[item.section].some(i => i.href === item.href)) {
      sections[item.section].push(item);
    }
  }

  // Merge always-on sections (Customer surfaces, Growth) so every shipped feature
  // is discoverable regardless of the industry's configured sidebar list.
  const freshHrefs = new Set<string>();
  for (const grp of ALWAYS_SECTIONS) {
    if (!sections[grp.section]) sections[grp.section] = [];
    for (const item of grp.items) {
      if (item.fresh) freshHrefs.add(item.href);
      if (!sections[grp.section].some(i => i.href === item.href)) {
        sections[grp.section].push(item);
      }
    }
  }
  // MOBILE-CHECK-2 F3 — the three sources above only de-duplicated within a section, so
  // "Parcel tracking" (Growth + Operations) and "Invoices" (Overview + Revenue) showed twice.
  // One link per destination across the whole sidebar; never removes the last visible copy.
  Object.assign(sections, dedupeNavSections(sections, SECTION_ORDER));

  async function handleSignOut() {
    setSigningOut(true);
    localStorage.removeItem('aria_active_business_id');
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
    if (signOutError) console.error('[sign-out]', signOutError.message);
    window.location.href = '/login';
  }

  // Initials for avatar
  const initials = (business.owner_name ?? business.name)
    .split(' ')
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() ?? '')
    .join('');

  // NEW LOOK — the same links, counts, locks and actions, drawn differently. Off unless this device turned it on.
  if (look === 'next') {
    const items = SECTION_ORDER.flatMap(s => sections[s] ?? []);
    const isLocked = (i: { flag?: string }) => !!i.flag && !hasFlag(i.flag);
    // Pages this industry's menu never lists (a café has no Stocktake link): "Everything" shows them, minus what the owner turned off.
    const more = Object.values(ALL_ITEMS).filter(i => !(i.industryFlag && disabledFeatures.has(i.industryFlag)) && !(business.pos_enabled === false && i.href.startsWith('/pos')));
    return <NextNav items={items} more={more} counts={href => (BADGE_MAP[href] ? badgeCounts[BADGE_MAP[href]] ?? 0 : 0)} locked={isLocked} business={business} kind={config.label} businesses={allBusinesses} switching={switching}
      onSwitch={handleSwitch} plan={planBadge(business)} health={health} healthNeedsData={healthNeedsData} collapsed={collapsed} setCollapsed={setCollapsed} onNavigate={onNavigate} signingOut={signingOut} onSignOut={handleSignOut} />;
  }

  return (
    <aside
      style={{
        width: collapsed ? 64 : 220,
        transition: 'width 200ms ease',
        flexShrink: 0,
        background: '#000',
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        overflowY: collapsed ? 'hidden' : 'auto',
        overflowX: 'hidden',
      }}
    >
      {/* AN-A spell 1: icon-micro — subtle scale/tilt on nav icon hover */}
      <style dangerouslySetInnerHTML={{ __html: `
        .an-nav-icon{transition:transform 220ms cubic-bezier(.34,1.56,.64,1)}
        a:hover>.an-nav-icon,button:hover>.an-nav-icon{transform:scale(1.18) rotate(-4deg)}
        @media (prefers-reduced-motion: reduce){.an-nav-icon{transition:none!important}a:hover>.an-nav-icon,button:hover>.an-nav-icon{transform:none!important}}
      ` }} />
      {/* Logo */}
      <div className="pt-[22px] pb-3 flex-shrink-0" style={{ padding: collapsed ? '22px 0 12px' : '22px 20px 12px' }}>
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <div className="text-lg font-medium tracking-tight"><span style={{ color: '#1D9E75' }}>a</span></div>
            <button
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar ([)"
              className="hidden md:flex w-8 h-8 rounded-lg items-center justify-center text-[rgba(255,255,255,0.55)] hover:text-white border border-[rgba(255,255,255,0.1)] hover:bg-[rgba(255,255,255,0.06)] transition-colors"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between mb-1.5">
            <div className="text-lg font-medium tracking-tight">
              <span className="text-white">aria</span>
              <span className="text-[#1D9E75]">OS</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setCollapsed(true)}
                aria-label="Collapse sidebar"
                title="Collapse sidebar ([)"
                className="hidden md:flex w-8 h-8 rounded-lg items-center justify-center text-[rgba(255,255,255,0.55)] hover:text-white border border-[rgba(255,255,255,0.1)] hover:bg-[rgba(255,255,255,0.06)] transition-colors"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
              </button>
              {onNavigate && (
                <button onClick={onNavigate} className="md:hidden w-8 h-8 rounded-lg flex items-center justify-center text-[rgba(255,255,255,0.55)] hover:text-white hover:bg-[rgba(255,255,255,0.06)] transition-colors" aria-label="Close menu">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
                </button>
              )}
            </div>
          </div>
        )}
        {!collapsed && (
          <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-full bg-[rgba(255,255,255,0.06)] border border-[rgba(255,255,255,0.08)]">
            <span className="text-[10px] text-[rgba(255,255,255,0.55)]">{config.label}</span>
          </div>
        )}
      </div>
      {/* Business switcher */}
      {!collapsed && (
      <div className="px-3 mb-3 flex-shrink-0 relative" ref={switcherRef}>
        <button
          onClick={() => setSwitcherOpen(o => !o)}
          className="w-full bg-[rgba(255,255,255,0.04)] border border-[rgba(255,255,255,0.07)] rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 hover:border-[rgba(255,255,255,0.12)] transition-colors"
        >
          <div className="min-w-0 text-left">
            <div className="text-[12px] font-semibold text-[rgba(255,255,255,0.85)] truncate leading-tight">
              {business.name}
            </div>
            <div className="text-[10px] text-[rgba(255,255,255,0.55)] mt-0.5 capitalize">
              {config.label}
            </div>
          </div>
          <SwitchIcon />
        </button>

        {switcherOpen && (
          <div className="absolute left-3 right-3 top-full mt-1 z-50 bg-[#1e1e28] border border-[rgba(255,255,255,0.1)] rounded-xl shadow-2xl overflow-hidden">
            {allBusinesses.map(biz => {
              const isActive = biz.id === business.id;
              return (
                <button
                  key={biz.id}
                  onClick={() => handleSwitch(biz.id)}
                  disabled={switching === biz.id}
                  className={'w-full px-3 py-2.5 flex items-center gap-2.5 text-left transition-colors ' + (isActive ? 'bg-[rgba(29,158,117,0.1)]' : 'hover:bg-[rgba(255,255,255,0.04)]')}
                >
                  {switching === biz.id ? (
                    <Spinner />
                  ) : (
                    <div className={'w-1.5 h-1.5 rounded-full flex-shrink-0 ' + (isActive ? 'bg-[#1D9E75]' : 'bg-[rgba(255,255,255,0.2)]')} />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] font-medium text-[rgba(255,255,255,0.8)] truncate">{biz.name}</div>
                    <div className="text-[10px] text-[rgba(255,255,255,0.5)] capitalize">{biz.industry}</div>
                  </div>
                  {isActive && (
                    <span className="text-[9px] font-semibold text-[#1D9E75] flex-shrink-0">Active</span>
                  )}
                </button>
              );
            })}
            <div className="border-t border-[rgba(255,255,255,0.06)] px-3 py-2">
              <Link
                href="/businesses"
                onClick={() => setSwitcherOpen(false)}
                className="text-[10px] text-[rgba(255,255,255,0.55)] hover:text-[#1D9E75] transition-colors flex items-center gap-1"
              >
                Manage all businesses →
              </Link>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Plan badge + health */}
      {!collapsed && (
      <div className="px-4 mb-4 space-y-2">
        <div className="bg-[rgba(29,158,117,0.12)] border border-[rgba(29,158,117,0.25)] rounded-lg px-3 py-2">
          {/* FIX-ROUND-3A P6 — was "{plan} plan · All features unlocked" for everyone (false after a
              trial or on a paid starter/growth plan; "starter plan" during a Pro trial). */}
          <div className="text-[11px] font-medium text-[#1D9E75] capitalize">{planBadge(business).title}</div>
          <div className="text-[10px] text-[rgba(255,255,255,0.55)] mt-0.5">{planBadge(business).sub}</div>
        </div>
        {!health && healthNeedsData && (
          <div className="px-1 flex items-center justify-between">
            <span className="text-[10px] text-[rgba(255,255,255,0.5)]">Business health</span>
            <span className="text-[10px] text-[rgba(255,255,255,0.55)]" title="Not enough data yet — add products or make a sale">needs data</span>
          </div>
        )}
        {health && (
          <div className="px-1">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-[rgba(255,255,255,0.5)]">Business health</span>
              <span className="text-[10px] font-bold" style={{ color: HEALTH_COLOR[health.grade] ?? '#9ca3af' }}>
                {health.grade}
              </span>
            </div>
            <div className="w-full h-1 rounded-full bg-[rgba(255,255,255,0.06)] overflow-hidden">
              <div className="h-full rounded-full transition-all duration-700"
                style={{ width: '' + health.score + '%', background: HEALTH_COLOR[health.grade] ?? '#9ca3af' }} />
            </div>
          </div>
        )}
      </div>
      )}

      {/* Nav */}
      <nav className="flex-1 px-2 pb-4">
        {SECTION_ORDER.map(sectionName => {
          const items = sections[sectionName];
          if (!items?.length) return null;
          return (
            <div key={sectionName} className="mb-3">
              {!collapsed && (
                <div className="px-3 py-1.5 text-[9px] uppercase tracking-[.1em] text-[rgba(255,255,255,0.55)] font-semibold">
                  {sectionName}
                </div>
              )}
              {items.map(item => {
                const isActive = item.href === '/dashboard'
                  ? pathname === '/dashboard'
                  : pathname === item.href || pathname.startsWith(item.href + '/');
                // SS — plan gating: if this item's flag isn't in the effective plan, lock it
                // and point the click at billing (upgrade opportunity, never a dead end).
                const locked = !!item.flag && !hasFlag(item.flag);
                return (
                  <Link
                    key={item.href + item.label}
                    href={locked ? `/dashboard/billing?upgrade=${item.flag}` : item.href}
                    target={locked ? undefined : item.target}
                    rel={!locked && item.target === '_blank' ? 'noopener noreferrer' : undefined}
                    onClick={item.target === '_blank' && !locked ? undefined : onNavigate}
                    title={collapsed ? (locked ? `${item.label} — upgrade to unlock` : item.label) : undefined}
                    className={
                      'flex items-center gap-2.5 py-2.5 md:py-2 mx-1 rounded-lg text-[12.5px] font-semibold transition-colors mb-0.5 ' +
                      (collapsed ? 'justify-center px-0 ' : 'px-3 ') +
                      (isActive ? 'bg-[rgba(29,158,117,0.15)] text-[#1D9E75]' : 'text-white hover:bg-[rgba(255,255,255,0.07)] hover:text-white')
                    }
                  >
                    <item.icon className="an-nav-icon w-[13px] h-[13px] flex-shrink-0" />
                    {!collapsed && (
                      <>
                        <span className="flex-1">{item.label}</span>
                        {/* SS — lock badge when the plan lacks this feature */}
                        {locked && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full font-semibold bg-[rgba(245,158,11,0.18)] text-amber-400" title="Upgrade to unlock">🔒</span>
                        )}
                        {/* Live count badge */}
                        {!locked && (() => {
                          const countKey = BADGE_MAP[item.href];
                          const liveCount = countKey ? (badgeCounts[countKey] ?? 0) : 0;
                          if (liveCount > 0) return (
                            <span className="text-[9px] px-1.5 py-0.5 rounded-full font-bold bg-red-500/20 text-red-400 min-w-[18px] text-center">
                              {liveCount > 99 ? '99+' : liveCount}
                            </span>
                          );
                          if (freshHrefs.has(item.href) && item.badge !== 'AI') return (
                            <span className="text-[9px] px-1.5 py-0.5 rounded-full font-bold bg-[rgba(217,245,78,0.22)] text-[#a5c400]">NEW</span>
                          );
                          if (item.badge) return (
                            <span className={
                              item.badge === 'AI'  ? 'text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-[rgba(29,158,117,0.2)] text-[#1D9E75]' :
                              item.badge === 'New' ? 'text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-[rgba(249,115,22,0.2)] text-orange-400' :
                              'text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-[rgba(245,158,11,0.2)] text-amber-400'
                            }>{item.badge}</span>
                          );
                          return null;
                        })()}
                      </>
                    )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Ask Aria — featured action */}
      <div className="px-3 pb-2 flex-shrink-0">
        {collapsed ? (
          <Link href="/dashboard/ask-aria" title="Ask Aria"
            className="flex items-center justify-center w-full py-2.5 rounded-xl text-sm font-semibold text-white transition-colors hover:opacity-90"
            style={{ background: 'linear-gradient(135deg,#1D9E75,#15875f)' }}>
            <span className="text-base">✦</span>
          </Link>
        ) : (
          <>
            <Link data-tour="ask_aria" href="/dashboard/ask-aria"
              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-sm font-semibold text-white transition-colors hover:opacity-90"
              style={{ background: 'linear-gradient(135deg,#1D9E75,#15875f)' }}>
              <span className="text-base">✦</span>
              Ask Aria
            </Link>
            <p className="text-[9px] text-center text-[rgba(255,255,255,0.5)] mt-1">⌘K anywhere</p>
          </>
        )}
      </div>

      {/* Collapse toggle */}
      <div className="px-3 pb-2 flex-shrink-0">
        <button
          onClick={() => setCollapsed(c => !c)}
          title={collapsed ? 'Expand sidebar ([)' : 'Collapse sidebar ([)'}
          className="w-full flex items-center justify-center py-1.5 rounded-lg text-[rgba(255,255,255,0.5)] hover:text-[rgba(255,255,255,0.5)] hover:bg-[rgba(255,255,255,0.04)] transition-colors"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="w-3.5 h-3.5">
            {collapsed
              ? <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              : <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            }
          </svg>
        </button>
      </div>

      {/* User footer — always visible */}
      <div className="px-3 py-3 border-t border-[rgba(255,255,255,0.05)] flex-shrink-0">
        <div className={collapsed ? 'flex flex-col items-center gap-2' : 'flex items-center gap-2.5'}>
          {/* Avatar */}
          <div className="w-8 h-8 rounded-full bg-[rgba(29,158,117,0.2)] border border-[rgba(29,158,117,0.3)] flex items-center justify-center flex-shrink-0" title={business.owner_name || business.name}>
            <span className="text-[11px] font-semibold text-[#1D9E75]">{initials || '?'}</span>
          </div>
          {/* Name + city — hidden when collapsed */}
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <div className="text-[12px] font-medium text-[rgba(255,255,255,0.75)] truncate leading-tight">
                {business.owner_name || business.name}
              </div>
              {business.city && (
                <div className="text-[10px] text-[rgba(255,255,255,0.5)] truncate">{business.city}</div>
              )}
            </div>
          )}
          {/* Action icons */}
          <div className={collapsed ? 'flex flex-col items-center gap-1' : 'flex items-center gap-1 flex-shrink-0'}>
            <Link
              href="/dashboard/settings"
              title="Business settings"
              aria-label="Business settings"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[rgba(255,255,255,0.5)] hover:text-[rgba(255,255,255,0.7)] hover:bg-[rgba(255,255,255,0.06)] transition-colors"
            >
              <SettingsIcon />
            </Link>
            <Link
              href="/profile"
              title="Account &amp; profile"
              aria-label="Account & profile"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[rgba(255,255,255,0.5)] hover:text-[rgba(255,255,255,0.7)] hover:bg-[rgba(255,255,255,0.06)] transition-colors"
            >
              <ProfileIcon />
            </Link>
            {/* CI-E2E-1 follow-up (re-run finding) — this icon-only button relied on `title` alone for
                its accessible name, which isn't reliably picked up by accessible-name computation
                (Playwright's getByRole included — e2e/auth.spec.ts's logout test couldn't find it, and
                the adjacent profile link's title="Account & profile" was ALSO matching the test's own
                "open the user menu first" heuristic, silently navigating away to /profile before ever
                reaching this button). Explicit aria-label fixes both the test and the real gap for
                screen-reader users, who have the same "title alone" reliability problem. */}
            <button
              onClick={handleSignOut}
              disabled={signingOut}
              title="Sign out"
              aria-label="Sign out"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[rgba(255,255,255,0.5)] hover:text-red-400 hover:bg-[rgba(239,68,68,0.08)] transition-colors disabled:opacity-40"
            >
              {signingOut ? <Spinner /> : <SignOutIcon />}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}

/* ─── Icons ─────────────────────────────────────────────────────── */
function CreditCardIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>;
}
function GridIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>;
}
function ChatIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"/></svg>;
}
function CalendarIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>;
}
function UsersIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path strokeLinecap="round" strokeLinejoin="round" d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>;
}
function DollarIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><line x1="12" y1="1" x2="12" y2="23"/><path strokeLinecap="round" d="M17 5H9.5a3.5 3.5 0 100 7h5a3.5 3.5 0 110 7H6"/></svg>;
}
function StarIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>;
}
function SearchIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>;
}
function AlertIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>;
}
function TrendingDownIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><polyline points="23 18 13.5 8.5 8.5 13.5 1 6"/><polyline points="17 18 23 18 23 12"/></svg>;
}
function FileTextIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>;
}
function FolderIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/></svg>;
}
function NewsIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10l6 6v10a2 2 0 01-2 2z"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>;
}
function CheckSquareIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><polyline points="9 11 12 14 22 4"/><path strokeLinecap="round" d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>;
}
function RegisterIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>;
}
function SettingsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3"/>
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
    </svg>
  );
}

function ShareIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>;
}
function ProfileIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="w-3.5 h-3.5"><circle cx="12" cy="8" r="4"/><path strokeLinecap="round" d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>;
}
function SignOutIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75"/></svg>;
}
function SwitchIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5"/></svg>;
}
function GlobeIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path strokeLinecap="round" d="M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"/></svg>;
}
function PlugIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"/></svg>;
}
function CameraIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z"/><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z"/></svg>;
}
function AlertTriangleIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.95 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"/></svg>;
}
function TruckIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12"/></svg>;
}
function Spinner() {
  return <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>;
}
function TeamIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z"/></svg>;
}
function InboxIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 13.5h3.86a2.25 2.25 0 012.012 1.244l.256.512a2.25 2.25 0 002.013 1.244h3.218a2.25 2.25 0 002.013-1.244l.256-.512a2.25 2.25 0 012.013-1.244h3.859m-19.5.338V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18v-4.162c0-.224-.034-.447-.1-.661L19.24 5.338a2.25 2.25 0 00-2.15-1.588H6.911a2.25 2.25 0 00-2.15 1.588L2.35 13.177a2.25 2.25 0 00-.1.661z"/></svg>;
}
function BoxIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z"/></svg>;
}
function MapPinIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z"/><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z"/></svg>;
}
function ClipboardIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25zM6.75 12h.008v.008H6.75V12zm0 3h.008v.008H6.75V15zm0 3h.008v.008H6.75V18z"/></svg>;
}
function ScanIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z"/><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 6.75h.75v.75h-.75v-.75zM6.75 16.5h.75v.75h-.75v-.75zM16.5 6.75h.75v.75h-.75v-.75zM13.5 13.5h.75v.75h-.75v-.75zM13.5 19.5h.75v.75h-.75v-.75zM19.5 13.5h.75v.75h-.75v-.75zM19.5 19.5h.75v.75h-.75v-.75zM16.5 16.5h.75v.75h-.75v-.75z"/></svg>;
}
function TagIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 009.568 3z"/><path strokeLinecap="round" strokeLinejoin="round" d="M6 6h.008v.008H6V6z"/></svg>;
}
function BuildingIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21"/></svg>;
}
function ArrowsIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5"/></svg>;
}
function ShoppingBagIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5V6a3.75 3.75 0 10-7.5 0v4.5m11.356-1.993l1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 01-1.12-1.243l1.264-12A1.125 1.125 0 015.513 7.5h12.974c.576 0 1.059.435 1.119 1.007z"/></svg>;
}
function BrainIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9.75 3.104v5.714a2.25 2.25 0 01-.659 1.591L5 14.5M9.75 3.104c-.251.023-.501.05-.75.082m.75-.082a24.301 24.301 0 014.5 0m0 0v5.714c0 .597.237 1.17.659 1.591L19.8 15.3M14.25 3.104c.251.023.501.05.75.082M19.8 15.3l-1.57.393A9.065 9.065 0 0112 15a9.065 9.065 0 00-6.23-.693L5 14.5m14.8.8l1.402 1.402c1.232 1.232.65 3.318-1.067 3.611A48.309 48.309 0 0112 21c-2.773 0-5.491-.235-8.135-.687-1.718-.293-2.3-2.379-1.067-3.61L5 14.5"/></svg>;
}
function TrendingUpIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18L9 11.25l4.306 4.307a11.95 11.95 0 015.814-5.519l2.74-1.22m0 0l-5.94-2.28m5.94 2.28l-2.28 5.941"/></svg>;
}
function HeartIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"/></svg>;
}
function BarChartIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zm9.75-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.625c0 .621-.504 1.125-1.125 1.125h-2.25A1.125 1.125 0 0112.75 19.875V8.25zm-4.875 6a1.125 1.125 0 00-1.125 1.125v4.5c0 .621.504 1.125 1.125 1.125h2.25c.621 0 1.125-.504 1.125-1.125v-4.5A1.125 1.125 0 0012.375 14.25H10.5z"/></svg>;
}
function ClipboardCheckIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M11.35 3.836c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m8.9-4.414c.376.023.75.05 1.124.08 1.131.094 1.976 1.057 1.976 2.192V16.5A2.25 2.25 0 0118 18.75h-2.25m-7.5-10.5H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V18.75m-7.5-10.5h6.375c.621 0 1.125.504 1.125 1.125v9.375m-8.25-3l1.5 1.5 3-3.75"/></svg>;
}
function TruckOutlineIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12"/></svg>;
}
function ReturnIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3"/></svg>;
}
function LayersIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6.429 9.75L2.25 12l4.179 2.25m0-4.5l5.571 3 5.571-3m-11.142 0L2.25 7.5 12 2.25l9.75 5.25-4.179 2.25m0 0L21.75 12l-4.179 2.25m0 0l4.179 2.25L12 21.75 2.25 16.5l4.179-2.25m11.142 0l-5.571 3-5.571-3"/></svg>;
}
function BuildIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z"/></svg>;
}
function ShieldIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"/></svg>;
}
function ReceiptIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9 14.25l6-6m4.5-3.493V21.75l-3.75-1.5-3.75 1.5-3.75-1.5-3.75 1.5V4.757c0-1.108.806-2.057 1.907-2.185a48.507 48.507 0 0111.186 0c1.1.128 1.907 1.077 1.907 2.185zM9.75 9h.008v.008H9.75V9zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm4.125 4.5h.008v.008h-.008V13.5zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z"/></svg>;
}
function PackageIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M21 7.5l-9-5.25L3 7.5m18 0l-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9"/></svg>;
}
function BarcodeIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zm9.75 0c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5zm-9.75 9.75c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5z"/></svg>;
}
function ScaleIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M12 3v17.25m0 0c-1.472 0-2.882.265-4.185.75M12 20.25c1.472 0 2.882.265 4.185.75M18.75 4.97A48.416 48.416 0 0012 4.5c-2.291 0-4.545.16-6.75.47m13.5 0c1.01.143 2.01.317 3 .52m-3-.52l2.62 10.726c.122.499-.106 1.028-.589 1.202a5.988 5.988 0 01-2.031.352 5.988 5.988 0 01-2.031-.352c-.483-.174-.711-.703-.59-1.202L18.75 4.971zm-16.5.52c.99-.203 1.99-.377 3-.52m0 0l2.62 10.726c.122.499-.106 1.028-.589 1.202a5.989 5.989 0 01-2.031.352 5.989 5.989 0 01-2.031-.352c-.483-.174-.711-.703-.59-1.202L5.25 4.971z"/></svg>;
}
function ArchiveIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z"/></svg>;
}
function CurrencyDollarIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>;
}
function SparklesIcon({ className }: { className?: string }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456zM16.894 20.567L16.5 21.75l-.394-1.183a2.25 2.25 0 00-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 001.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 001.423 1.423l1.183.394-1.183.394a2.25 2.25 0 00-1.423 1.423z"/></svg>;
}