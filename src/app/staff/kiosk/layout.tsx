import type { Metadata } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = { title: 'Team clock', manifest: '/staff/kiosk/manifest.webmanifest', appleWebApp: { capable: true, title: 'Team clock', statusBarStyle: 'default' } }
export default function KioskLayout({ children }: { children: ReactNode }) { return children }
