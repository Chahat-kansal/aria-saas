'use client'
/** M34 — one closing, for the owner. Opened from Close register. */
import Link from 'next/link'
import { useParams } from 'next/navigation'
import ClosingPage, { type RegisterFigures } from '@/components/pos/close-day/ClosingPage'
import { useRead } from '@/lib/query/use-read'
import type { DayReport } from '@/lib/pos/close-day'

export default function ClosedDayPage() {
  const { id } = useParams<{ id: string }>(), read = useRead<{ report: DayReport; register: RegisterFigures | null; not_done: string[]; kept_deposits?: { cents: number; bookings: number } | null }>('/api/pos/close-day?id=' + id)
  return (
    <div style={{ minHeight: '100%', background: '#fafaf6' }}><div style={{ maxWidth: 560, margin: '0 auto', padding: 16 }}>
      {read.data?.report ? <ClosingPage report={read.data.report} register={read.data.register} notDone={read.data.not_done} kept={read.data.kept_deposits} /> : <p role="status" style={{ color: '#1a1a16', fontSize: 15 }}>{read.error ? 'This closing could not be opened. If it was done with no signal, it arrives when the till is back online.' : 'Opening…'}</p>}
      <Link href="/pos/close" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, color: '#1a1a16', textDecoration: 'underline' }}>Back to Close register</Link>
    </div></div>
  )
}
