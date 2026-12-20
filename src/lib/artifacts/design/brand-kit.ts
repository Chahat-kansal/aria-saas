// PARITY-7 P1 (C6) — the business's BRAND KIT, applied to every artifact.
//
// Nothing new is stored. The kit is read from the two places an owner already sets it:
//   · businesses.name / businesses.logo_url                     (Settings → business profile)
//   · menu_configs.brand_kit on the DEFAULT menu {accent, font, logoEmoji}   (POS → Menu Builder)
// One reader, used by the artifact engine, the size renderer and the reel. Menu Builder's own theme
// (src/lib/menu/menu-theme.ts) stays the source of the font list, so the two cannot drift.
//
// Safety: the accent is used only when it clears 3:1 on the page (WCAG large text / marks — the same
// bar resolvePalette applies to a model-chosen accent); the logo is used only when it is an https URL;
// the font only when it is one Menu Builder offers. Anything else is ignored and NAMED in `notes`.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { FONTS } from '@/lib/menu/menu-theme'
import { AA_LARGE, contrastRatio, parseHex, type Palette } from './tokens'

export interface BrandKit {
  name: string | null
  logoUrl: string | null
  logoEmoji: string | null
  accent: string | null
  /** A Menu Builder font id ('Fraunces', 'Space Grotesk', 'Cormorant', 'Playfair Display', 'Inter'). */
  font: string | null
  /** Where each part came from, for the "brand kit" line under an artifact. */
  sources: string[]
}

export const EMPTY_BRAND_KIT: BrandKit = { name: null, logoUrl: null, logoEmoji: null, accent: null, font: null, sources: [] }

/** Pure: rows → kit. Unusable values are dropped (never guessed). */
export function brandKitFromRows(
  biz: { name?: unknown; logo_url?: unknown } | null,
  menuBrandKit: unknown,
  appBase: string | null = process.env.NEXT_PUBLIC_APP_URL ?? null,
): BrandKit {
  const kit: BrandKit = { ...EMPTY_BRAND_KIT, sources: [] }
  if (biz) {
    if (typeof biz.name === 'string' && biz.name.trim()) kit.name = biz.name.trim().slice(0, 120)
    const logo = typeof biz.logo_url === 'string' ? absoluteLogoUrl(biz.logo_url.trim(), appBase) : null
    if (logo) { kit.logoUrl = logo; kit.sources.push('logo from your business profile') }
  }
  const bk = menuBrandKit && typeof menuBrandKit === 'object' && !Array.isArray(menuBrandKit) ? menuBrandKit as Record<string, unknown> : {}
  if (typeof bk.accent === 'string' && parseHex(bk.accent)) { kit.accent = bk.accent.trim().startsWith('#') ? bk.accent.trim() : '#' + bk.accent.trim(); kit.sources.push('colour from Menu Builder') }
  if (typeof bk.font === 'string' && Object.prototype.hasOwnProperty.call(FONTS, bk.font)) { kit.font = bk.font; kit.sources.push('font from Menu Builder') }
  if (typeof bk.logoEmoji === 'string' && bk.logoEmoji.trim() && [...bk.logoEmoji.trim()].length <= 4) kit.logoEmoji = bk.logoEmoji.trim()
  return kit
}

/**
 * A logo the page can load: an https URL as stored, or an app-relative path (e.g. Sip's "/cx/sip-….png",
 * served by Aria itself — read live 21 Dec 2026) resolved against the app's own https base. Anything
 * else (http, javascript:, data:, protocol-relative, a path with "..") is dropped.
 */
export function absoluteLogoUrl(raw: string, appBase: string | null): string | null {
  if (/^https:\/\/[^\s"'<>]+$/i.test(raw)) return raw
  if (/^\/(?!\/)[A-Za-z0-9._~%\-\/]+$/.test(raw) && !raw.includes('..') && appBase && /^https:\/\/[^\s"'<>\/]+/i.test(appBase)) return appBase.replace(/\/+$/, '') + raw
  return null
}

/** Read the kit. A failed read is thrown (RULE 7) — the engine catches it and says so in the note. */
export async function loadBrandKit(businessId: string): Promise<BrandKit> {
  const [biz, menu] = await Promise.all([
    supabaseAdmin.from('businesses').select('name, logo_url').eq('id', businessId).maybeSingle(),
    supabaseAdmin.from('menu_configs').select('brand_kit, is_default').eq('business_id', businessId)
      .order('is_default', { ascending: false }).order('created_at', { ascending: true }).limit(1).maybeSingle(),
  ])
  if (biz.error) throw new Error('brand kit: business read failed: ' + biz.error.message)
  if (menu.error) throw new Error('brand kit: menu settings read failed: ' + menu.error.message)
  return brandKitFromRows(biz.data as { name?: unknown; logo_url?: unknown } | null, (menu.data as { brand_kit?: unknown } | null)?.brand_kit ?? null)
}

/** Google Fonts family query for a Menu Builder font (the house fonts are always loaded). */
export function brandFontFamilyParam(font: string | null): string | null {
  if (!font || font === 'Fraunces' || font === 'Inter') return null
  if (!Object.prototype.hasOwnProperty.call(FONTS, font)) return null
  return 'family=' + font.replace(/ /g, '+') + ':ital,wght@0,400..700;1,400..700'
}

/**
 * Pure: apply the kit to a palette. The brand accent replaces the palette accent unless the spec set
 * its own (the owner asked for a look) — and only when it clears 3:1 on the paper. The brand font
 * becomes the display face. Returns notes for anything that was NOT applied, and why.
 */
export function applyBrandKit(p: Palette, kit: BrandKit | null, specAccent?: string): { palette: Palette; notes: string[] } {
  if (!kit) return { palette: p, notes: [] }
  const notes: string[] = []
  let out = p
  if (kit.accent && !specAccent) {
    const ratio = contrastRatio(kit.accent, p.paper)
    if (ratio !== null && ratio >= AA_LARGE) out = { ...out, accent: kit.accent, series: [out.series[0]!, kit.accent, ...out.series.slice(2)] }
    else notes.push('your brand colour ' + kit.accent + ' is too light to read on this page (' + (ratio ?? 0).toFixed(2) + ':1, needs 3:1), so the standard accent was used')
  }
  if (kit.font) out = { ...out, displayFont: FONTS[kit.font] ?? out.displayFont }
  return { palette: out, notes }
}
