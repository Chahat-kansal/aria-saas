import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { EARLY_WORDS } from '@/lib/staff/portal-words-load'
import StaffShell from './StaffShell'

// TEAM-1 — the staff app installs as its own app. It used to inherit the dashboard's manifest, so "Add to Home Screen" opened the owner's login.
export const metadata: Metadata = {
  title: 'My shifts',
  manifest: '/staff/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'My shifts', statusBarStyle: 'default' },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#2D5240' }

export default function Layout({ children }: { children: ReactNode }) {
  return <><script dangerouslySetInnerHTML={{ __html: EARLY_WORDS }} /><StaffShell>{children}</StaffShell></>
}
