/**
 * Which of the venue's menus is showing right now, and what it charges. Moved here from
 * app/menu/[slug]/page.tsx (EXTERNAL-1) so the price a customer is SHOWN and the price the order route
 * CHARGES come from the same function: the page applied `price_override`, the order route did not.
 */
import { toAESTWallClock } from '@/lib/date-au'

export type ItemOverride = { desc?: string; photo_url?: string; badge?: string; price_override?: number; hidden?: boolean }
export type SchedulableMenu = {
  menu_key: string; is_default: boolean; active_from: string | null; active_to: string | null; days_of_week: number[] | null
  item_overrides?: Record<string, ItemOverride> | null
}

/** The daypart menu whose schedule matches the venue's clock, otherwise the default one. */
export function resolveActiveMenu<T extends SchedulableMenu>(configs: T[], tz?: string | null, at: Date = new Date()): T | null {
  if (configs.length === 0) return null
  const defaultMenu = configs.find(c => c.is_default) ?? configs[0]
  // FIX-ROUND-6 P2 — current time in the VENUE's zone. Shifted Date: read its UTC fields.
  const venueWall = toAESTWallClock(at.toISOString(), tz)
  const dow = venueWall.getUTCDay()
  const minutes = venueWall.getUTCHours() * 60 + venueWall.getUTCMinutes()
  for (const cfg of configs) {
    if (cfg.is_default) continue
    if (!cfg.active_from || !cfg.active_to || !cfg.days_of_week || cfg.days_of_week.length === 0) continue
    if (!cfg.days_of_week.includes(dow)) continue
    const [fh, fm] = cfg.active_from.split(':').map(Number)
    const [th, tm] = cfg.active_to.split(':').map(Number)
    if (minutes >= fh * 60 + fm && minutes < th * 60 + tm) return cfg
  }
  return defaultMenu
}

/** product id → the price this menu shows instead of the product's own. Only real, non-negative numbers count. */
export function priceOverrides(menu: SchedulableMenu | null | undefined): Map<string, number> {
  const out = new Map<string, number>()
  for (const [id, o] of Object.entries(menu?.item_overrides ?? {})) {
    if (typeof o?.price_override === 'number' && Number.isFinite(o.price_override) && o.price_override >= 0) out.set(id, o.price_override)
  }
  return out
}
