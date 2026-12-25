// FIX-SWEEP-B — per-page browser tab title (see src/lib/ui/page-titles.ts). Pass-through layout.
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import TeamLook from '@/components/staff/TeamLook'
import TeamNav from '@/components/staff/TeamNav'
import { PAGE_TITLES } from '@/lib/ui/page-titles'

export const metadata: Metadata = { title: PAGE_TITLES['/dashboard/staff'] }

export default function Layout({ children }: { children: ReactNode }) {
  return <TeamLook><TeamNav />{children}</TeamLook>
}
