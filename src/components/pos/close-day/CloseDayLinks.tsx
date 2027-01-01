'use client'
/** M34 — on the Close register page: the walk (it runs on the till, where it works with no signal) and the last closings. */
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'

export default function CloseDayLinks({ open, style }: { open: boolean; style?: React.CSSProperties }) {
  const list = useRead<{ closings: Array<{ id: string; at: string; by: string | null; to_look_at: number }> }>('/api/pos/close-day?list=1').data?.closings ?? []
  if (!open && list.length === 0) return null
  const link: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', minHeight: 44, color: 'var(--text-primary)', textDecoration: 'underline', fontSize: 14 }
  return (
    <div style={{ color: 'var(--text-primary)', ...style }}>
      {open && <Link href="/pos/terminal?closeday=1" style={{ ...link, fontWeight: 700 }}>Close the day step by step</Link>}
      {list.length > 0 && <details><summary style={{ minHeight: 44, lineHeight: '44px', fontSize: 14, cursor: 'pointer' }}>Last closings</summary>{list.map(c => <div key={c.id}><Link href={'/pos/close/day/' + c.id} style={link}>{new Date(c.at).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{c.by ? `, ${c.by}` : ''}: {c.to_look_at === 0 ? 'all done' : `${c.to_look_at} to look at`}</Link></div>)}</details>}
    </div>
  )
}
