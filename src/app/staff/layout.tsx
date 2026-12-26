import type { ReactNode } from 'react'
import { EARLY_WORDS } from '@/lib/staff/portal-words-load'
import { WithLogin } from '@/components/staff-app/WithLogin'
import StaffShell from './StaffShell'

export { metadata, viewport } from './head'

export default function Layout({ children }: { children: ReactNode }) {
  return <><script dangerouslySetInnerHTML={{ __html: EARLY_WORDS }} /><WithLogin /><StaffShell>{children}</StaffShell></>
}
