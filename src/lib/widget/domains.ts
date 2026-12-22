/** The pure half of lib/widget/origin.ts: safe in the browser (the settings page checks an address with it). */

/** Shared hosts: naming one of these would open the widget to every site on it. */
const SHARED = new Set(['com.au', 'net.au', 'org.au', 'co.nz', 'co.uk', 'wixsite.com', 'wix.com', 'myshopify.com', 'squarespace.com', 'wordpress.com', 'webflow.io', 'github.io', 'netlify.app', 'vercel.app', 'godaddysites.com', 'weebly.com', 'blogspot.com', 'pages.dev'])

/** 'https://www.MySite.com.au/menu' → 'mysite.com.au'; anything that is not one real site address → null. */
export function normaliseDomain(raw: string | null | undefined): string | null {
  const host = (raw ?? '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#:]/)[0].replace(/^www\./, '').replace(/\.$/, '')
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host) || SHARED.has(host)) return null
  return host
}

/** One or more addresses, separated by commas, spaces or new lines. */
export function domainList(...raw: Array<string | null | undefined>): string[] {
  return Array.from(new Set(raw.flatMap(r => (r ?? '').split(/[\s,;]+/)).map(normaliseDomain).filter((d): d is string => !!d)))
}
