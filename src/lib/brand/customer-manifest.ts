import { shortName } from '@/lib/owner-app/pwa'
import { fullLogoUrl } from './brand'

/** The shop's icon on a phone: its logo, else its first letter. */
export const appIcon = (slug: string, logo: string | null | undefined) => fullLogoUrl(logo) ?? '/api/public/share-card/' + encodeURIComponent(slug) + '?as=icon'

/** The customer app as a phone keeps it: this shop's name and icon, opening this shop. Pure. */
export function customerManifest(b: { name: string; slug: string; logo: string | null }) {
  const home = '/' + encodeURIComponent(b.slug), icon = appIcon(b.slug, b.logo)
  return {
    id: home, name: b.name, short_name: shortName(b.name), start_url: home, scope: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#0a0a0a',
    icons: [{ src: icon, sizes: '512x512', type: 'image/png', purpose: 'any' }],
  }
}
