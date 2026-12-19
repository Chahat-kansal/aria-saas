// MOBILE-CHECK-2 F2 — developer/ops alerts must not reach the owner.
//
// Found live on 19 Dec 2026: Ask Aria showed the owner "Briefing pipeline stalled — only 0 rows
// written in last 24h. Check the generate-briefings cron…". That row is written by the wiring
// monitor (src/app/api/cron/aria-health-monitor/route.ts) into aria_actions, per business, as
// category 'system_health', source 'cron:aria-health-monitor' — the same table every owner surface
// reads its "pending decisions" from, with nothing distinguishing it.
//
// How alerts are scoped (preflight, production 19 Dec 2026): 97 rows carry category
// 'system_health', all from that one source (7 pending, 86 expired, 4 dismissed), across five
// checks — briefing_table_writes_24h, pending_aria_actions, headless_sales, payments_coverage_pct,
// total_amount_drift. Every one of their recommendations is an engineering instruction ("Check the
// generate-briefings cron", "Query pos_sales vs pos_sale_items"). aria_actions.category is
// NULLABLE (0 null rows today), so the owner filter keeps NULL explicitly.
//
// The writer is NOT changed: the rows still land in aria_actions and aria_wiring_health_checks,
// and system-level (business_id null) checks still open support_tickets for /admin/support.
// This module is the ONE place that says what an ops alert is; owner reads apply
// `.or(OWNER_VISIBLE_ACTIONS_OR)` and src/lib/aria/ops-alerts.test.ts rails every owner surface onto it.

/** aria_actions.category values that are developer/ops alerts, never owner decisions. */
export const OPS_ALERT_CATEGORIES: readonly string[] = ['system_health']
/** aria_actions.source values that only ever produce ops alerts. */
export const OPS_ALERT_SOURCES: readonly string[] = ['cron:aria-health-monitor']

export function isOpsAlert(row: { category?: string | null; source?: string | null }): boolean {
  return (row.category != null && OPS_ALERT_CATEGORIES.includes(row.category))
    || (row.source != null && OPS_ALERT_SOURCES.includes(row.source))
}

/**
 * PostgREST `or` filter that keeps owner-visible rows: category NULL, or not an ops category.
 * A plain `not in` alone would silently drop NULL-category rows (SQL `NULL NOT IN (…)` is not true).
 */
export const OWNER_VISIBLE_ACTIONS_OR =
  `category.is.null,category.not.in.(${OPS_ALERT_CATEGORIES.join(',')})`

