'use client'
import Link from 'next/link'
import { Card, PageTop, T } from '@/components/staff-app/ui'

const LINKS = [
  { href: '/staff/portal/leave', label: 'Leave', note: 'Ask for time off, see what was approved' },
  { href: '/staff/portal/availability', label: "When I can't work", note: 'So you are not rostered or offered those times' },
  { href: '/staff/portal/documents', label: 'Certificates', note: 'RSA, food safety, first aid' },
  { href: '/staff/portal/training', label: 'Training', note: 'Courses and quizzes' },
]
export default function MorePage() {
  return (
    <div>
      <PageTop title="More" />
      <Card style={{ padding: '2px 16px' }}>
        {LINKS.map((l, i) => <Link key={l.href} href={l.href} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 66, textDecoration: 'none', borderTop: i ? '1px solid ' + T.line : 'none' }}><span><b style={{ display: 'block', fontSize: 16, fontWeight: 600, color: T.ink }}>{l.label}</b><span style={{ fontSize: 14, color: T.muted }}>{l.note}</span></span><span aria-hidden="true" style={{ color: T.muted, fontSize: 20 }}>›</span></Link>)}
      </Card>
      <p style={{ fontSize: 14, color: T.muted, lineHeight: 1.5, margin: '18px 4px 0' }}>To put this on your phone, open your browser&apos;s menu and choose Add to Home Screen.</p>
    </div>
  )
}
