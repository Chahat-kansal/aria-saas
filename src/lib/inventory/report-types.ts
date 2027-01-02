import type { InvCapability } from '@/lib/inventory/tile-manifest'

// The names only, so a page can list the reports without bringing in the code that works them out.
export type ReportType =
  | 'sold_vs_stock' | 'stock_value' | 'shrinkage_waste' | 'dead_stock' | 'reorder'
  | 'days_cover' | 'count_accuracy' | 'received_vs_ordered' | 'expiring' | 'movement_audit'
  | 'transfers' | 'top_sellers' | 'margin' | 'food_cost_variance'
  /** M269 — join areas; listed in lib/reports/library.ts, never in the staff app. */
  | 'sales_per_hour' | 'waste_vs_sales'
export type Period = 'daily' | 'weekly'

// Each entry may carry capability gates (AND): a report only lists for a business that has ALL of them.
// INV-3 gating: Transfers needs >1 outlet (multiOutlet); Expiring needs a perishable industry. The gate hides
// a report from the LIBRARY list — it never blocks generation if requested directly (so a deep link still works).
export const REPORT_LIBRARY: Array<{ type: ReportType; title: string; blurb: string; capabilities?: InvCapability[] }> = [
  { type: 'sold_vs_stock', title: 'Sold vs in-stock', blurb: 'Units sold this period against current on-hand + variances' },
  { type: 'stock_value', title: 'Stock value', blurb: 'Inventory at cost and retail, margin and completeness' },
  { type: 'margin', title: 'Margin by product & category', blurb: 'Cost vs retail vs realised sold margin; flags thin margins' },
  { type: 'top_sellers', title: 'Top sellers & velocity', blurb: 'Units + revenue by product with ABC velocity class' },
  { type: 'shrinkage_waste', title: 'Shrinkage & waste', blurb: 'Waste $ and negative adjustments by product and staff' },
  { type: 'dead_stock', title: 'Dead stock', blurb: 'Slow/zero movers and the value tied up in them' },
  { type: 'reorder', title: 'Low stock & reorder', blurb: 'Below reorder point with days-of-cover + suggested qty' },
  { type: 'days_cover', title: 'Days of cover', blurb: 'On-hand ÷ velocity, fastest-to-run-out first' },
  { type: 'count_accuracy', title: 'Count accuracy', blurb: 'Stocktake accuracy by staff member' },
  { type: 'received_vs_ordered', title: 'Received vs ordered', blurb: 'Purchase orders received against ordered' },
  { type: 'transfers', title: 'Transfers', blurb: 'Inter-outlet stock movements in the period', capabilities: ['multiOutlet'] },
  { type: 'expiring', title: 'Expiring stock', blurb: 'Items nearing expiry → markdown candidates', capabilities: ['perishable'] },
  { type: 'movement_audit', title: 'Stock movement audit', blurb: 'The adjustment + waste ledger for the period' },
  { type: 'food_cost_variance', title: 'Food cost variance (AvT)', blurb: 'Theoretical ingredient usage (recipe × sold) vs actual depletion — the $ gap reveals over-portioning, waste or untracked loss' },
]
