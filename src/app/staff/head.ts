import type { Metadata, Viewport } from 'next'

// TEAM-1 — the staff app installs as its own app. It used to inherit the dashboard's manifest, so "Add to Home Screen" opened the owner's login.
export const metadata: Metadata = {
  title: 'My shifts',
  manifest: '/staff/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'My shifts', statusBarStyle: 'default' },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#2D5240' }
