/**
 * EXTERNAL-1 — page title and share preview for a page a customer opens. Without this every customer page
 * was titled "Aria POS — AI for Australian Retail" and, pasted into Messages or WhatsApp, previewed as an
 * advert for Aria instead of the venue. `absolute` keeps the product suffix off the venue's own pages.
 */
import type { Metadata } from 'next'
import { publicOrigin } from './site-url'

export function customerPageMetadata(o: {
  title: string; description: string; path?: string; image?: string | null; siteName?: string | null; noindex?: boolean
  /** MS-BRAND — the shop's address name. With no logo, the preview is the shop's name in type (api/public/share-card), not our advert. */
  shop?: string | null
}): Metadata {
  const url = o.path ? publicOrigin() + o.path : undefined
  // A logo is stored either as a full address or as a path on this site (Sip's is '/cx/sip-logo.png').
  const image = o.image && /^https?:\/\//.test(o.image) ? o.image : publicOrigin() + (o.image?.startsWith('/') && !o.image.startsWith('//') ? o.image : o.shop ? '/api/public/share-card/' + encodeURIComponent(o.shop) : '/og-default.png')
  return {
    title: { absolute: o.title },
    description: o.description,
    ...(url ? { alternates: { canonical: url } } : {}),
    ...(o.noindex ? { robots: { index: false, follow: false } } : {}),
    openGraph: { title: o.title, description: o.description, type: 'website', ...(url ? { url } : {}), ...(o.siteName ? { siteName: o.siteName } : {}), images: [{ url: image }] },
    twitter: { card: 'summary', title: o.title, description: o.description, images: [image] },
  }
}

/** Pages that carry someone's private details behind a token: named, never indexed, no details in the preview. */
export function privateLinkMetadata(title: string, description: string): Metadata {
  return customerPageMetadata({ title, description, noindex: true })
}
