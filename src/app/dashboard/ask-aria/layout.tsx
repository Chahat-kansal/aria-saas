// FIX-ROUND-7 P6 (phone audit 5, row 31) — Ask Aria's browser tab read "Dashboard | Aria POS…": the route
// had no layout of its own, so it inherited the dashboard home's title. Pass-through layout, title only
// (see src/lib/ui/page-titles.ts). Its sub-pages (ax, classic, intelligence) inherit "Ask Aria".
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { PAGE_TITLES } from '@/lib/ui/page-titles'

export const metadata: Metadata = { title: PAGE_TITLES['/dashboard/ask-aria'] }

export default function Layout({ children }: { children: ReactNode }) {
  return <>{children}</>
}
