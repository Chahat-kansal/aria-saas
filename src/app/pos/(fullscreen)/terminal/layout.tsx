'use client'
/**
 * The Terminal button opens the till this device chose in POS settings > Till design: the current one (page.tsx beside this file,
 * unchanged) until a design is picked, then the new one, at the same address. Only one of the two is ever running.
 */
import dynamic from 'next/dynamic'
import { useTillChoice } from '@/lib/pos/till-design'

const wait = <div role="status" aria-label="Opening the till" style={{ minHeight: '100dvh', background: 'var(--bg-base)' }} />
const NewTill = dynamic(() => import('../terminal-next/page'), { ssr: false, loading: () => wait })

export default function TerminalLayout({ children }: { children: React.ReactNode }) {
  const choice = useTillChoice()
  if (choice === undefined) return wait // not read yet: starting one till and swapping it would run both
  return choice ? <NewTill /> : <>{children}</>
}
