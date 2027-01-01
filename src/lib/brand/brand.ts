/**
 * MS-BRAND — the shop's own name and mark, wherever a customer reads them. Client-safe and pure.
 * One logo is stored (businesses.logo_url). The receipt's black and white copy sits beside it under a name that can
 * be worked out, so there is no second column to keep in step. A logo saved some other way has no such copy: it is used as it is.
 */
import { publicOrigin } from '@/lib/public/site-url'

export const LOGO_FOLDER = 'business-logos'
const OURS = new RegExp('/' + LOGO_FOLDER + '/[0-9a-f-]+/[0-9a-z-]+\\.png$', 'i')

/** The copy for a printer: one colour, white space cut off. */
export function receiptLogo(logo: string | null | undefined): string | null {
  if (!logo) return null
  return OURS.test(logo) ? logo.replace(/\.png$/i, '-receipt.png') : logo
}

/** A logo is stored as a full address or as a path on this site. Mail, printers and share previews need the full address. */
export function fullLogoUrl(logo: string | null | undefined): string | null {
  if (!logo) return null
  if (/^https?:\/\//.test(logo)) return logo
  return logo.startsWith('/') && !logo.startsWith('//') ? publicOrigin() + logo : null
}

const OUR_NAMES = /^aria\s*(pos|os)?$/i
/** The first name that is really the shop's. The till starts out calling itself "AriaPOS" until the shop's details arrive. */
export function shopName(...names: Array<string | null | undefined>): string {
  return names.map(n => String(n ?? '').trim()).find(n => n && !OUR_NAMES.test(n)) ?? ''
}

/** What nobody chose: the column's old default, and the words the till's own settings start with. */
const NOT_CHOSEN = /^(aria\s+)?(rewards|loyalty)$/i
/** The loyalty programme's name: the owner's, else the shop's own name. Never ours. */
export function chosenRewardsName(...names: Array<string | null | undefined>): string | null {
  return names.map(n => String(n ?? '').trim()).find(n => n && !NOT_CHOSEN.test(n)) ?? null
}
export function rewardsName(b: { name?: string | null; loyalty_program_name?: string | null } | null | undefined, tillName?: string | null): string {
  const chosen = chosenRewardsName(b?.loyalty_program_name, tillName)
  if (chosen) return chosen
  const shop = shopName(b?.name)
  return shop ? (/\brewards$/i.test(shop) ? shop : shop + ' Rewards') : 'Rewards'
}

/** A shop's name as the sender of an email. Quoted, so "Bread, Butter & Co" is one sender and nothing in a name can add an address. */
export function senderName(name: string | null | undefined, otherwise: string): string {
  const clean = shopName(name).replace(/[\u0000-\u001f\u007f"\\<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70)
  return '"' + (clean || otherwise) + '"'
}

/** The logo at the top of an email; nothing at all when there is none. The name is always written under it, so mail that hides pictures still says who it is from. */
export function emailLogo(logo: string | null | undefined): string {
  const url = fullLogoUrl(logo)
  return url ? `<img src="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}" alt="" width="72" height="72" style="display:block;width:72px;height:72px;margin:0 auto 12px;border-radius:14px;">` : ''
}
