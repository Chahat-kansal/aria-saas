// M16 — the white Board look of the Team pages, which follows the owner's own choice of look.
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import TeamLook from '@/components/staff/TeamLook'
import { PAGE_TITLES } from '@/lib/ui/page-titles'

export const metadata: Metadata = { title: PAGE_TITLES['/dashboard/settings/capabilities/decisions'] }

export default function Layout({ children }: { children: ReactNode }) {
  return <TeamLook>{children}</TeamLook>
}
