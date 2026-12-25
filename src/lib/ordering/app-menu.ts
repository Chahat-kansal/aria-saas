/**
 * ONE-MENU — the menu a customer sees in the app, with everything the owner set in the menu editor applied: which
 * menu is on now, the order of its sections, hidden items, menu prices, own photos, words and badges. The app read
 * the bare product list, and the older QR page read all of this, so one shop had two different menus.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { priceOverrides, resolveActiveMenu, type ItemOverride, type SchedulableMenu } from './menu-config'

export type AppMenu = SchedulableMenu & { section_order?: string[] | null }
export type MenuItem = { id: string; name: string; description: string | null; price: number; image_url: string | null }

/** null = the shop has made no menu; every item then shows as it is. `key` picks one by name (a link for one menu). */
export async function loadActiveMenu(businessId: string, timezone?: string | null, key?: string | null): Promise<AppMenu | null> {
  const { data, error } = await supabaseAdmin.from('menu_configs').select('menu_key, is_default, active_from, active_to, days_of_week, item_overrides, section_order')
    .eq('business_id', businessId).order('is_default', { ascending: false }).order('created_at', { ascending: true })
  if (error) { console.error('[app-menu] menus unread:', error.message); return null }
  const all = (data ?? []) as AppMenu[]
  return (key ? all.find(m => m.menu_key === key) : undefined) ?? resolveActiveMenu(all, timezone)
}

/** Pure. Items the menu hides are gone; the rest carry the menu's own price, photo, words and badge. */
export function onMenu<P extends MenuItem>(items: readonly P[], menu: AppMenu | null): Array<P & { badge: string | null }> {
  const prices = priceOverrides(menu), over = (menu?.item_overrides ?? {}) as Record<string, ItemOverride>
  return items.filter(p => !over[p.id]?.hidden).map(p => {
    const o = over[p.id]
    return { ...p, price: prices.get(p.id) ?? p.price, image_url: o?.photo_url !== undefined ? o.photo_url : p.image_url, description: o?.desc !== undefined ? o.desc : p.description, badge: o?.badge?.trim() || null }
  })
}
/** Pure. The owner's own order first, then the rest as they were. */
export function inMenuOrder<C extends { id: string }>(cats: readonly C[], menu: AppMenu | null): C[] {
  const at = new Map((Array.isArray(menu?.section_order) ? menu!.section_order! : []).map((id, i) => [id, i]))
  return cats.map((c, i) => ({ c, i })).sort((a, b) => (at.get(a.c.id) ?? 9999) - (at.get(b.c.id) ?? 9999) || a.i - b.i).map(x => x.c)
}
