'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CalendarCard } from '@/components/staff-app/CalendarCard'
import { InstallCard } from '@/components/staff-app/Install'
import { Btn, Card, FIELD, Label, Note, PageTop, send, T, Title } from '@/components/staff-app/ui'

/** TEAM-2 — a person's own PIN for the wall tablet at work. It is kept as a scrambled value; nobody, the owner included, can read it back. */
function TabletPin() {
  const [pin, setPin] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const save = async () => { setBusy(true); setMsg(null); const r = await send('/api/staff/portal/kiosk', 'POST', { action: 'my_pin', pin }); setBusy(false); setMsg(r.ok ? { ok: true, text: 'Saved. Use it on the tablet at work.' } : { ok: false, text: r.error }); if (r.ok) setPin('') }
  return (
    <>
      <Title>Tablet PIN</Title>
      <Card>
        <p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>If your work has a tablet for clocking in, this is the PIN you type on it. Setting a new one replaces the old one.</p>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}><Label text="New PIN, 4 to 6 digits"><input inputMode="numeric" autoComplete="off" type="password" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} style={{ ...FIELD, fontSize: 20, letterSpacing: 5 }} /></Label></div>
          <Btn disabled={pin.length < 4} busy={busy} onClick={() => void save()}>Save</Btn>
        </div>
        {msg && <Note tone={msg.ok ? 'good' : 'bad'}>{msg.text}</Note>}
      </Card>
    </>
  )
}

const LINKS = [
  { href: '/staff/portal/details', label: 'My details', note: 'Phone, emergency contact, bank, super and tax' },
  { href: '/staff/portal/ask', label: 'Ask about me', note: 'Shifts, pay, hours and leave, in your own words' },
  { href: '/staff/portal/papers', label: 'My papers', note: 'Paperwork to finish and what you have signed' },
  { href: '/staff/portal/recipes', label: 'Recipes', note: 'How to make it, and what you are signed off on' },
  { href: '/staff/payslips', label: 'My pay slips', note: 'Every pay run you were in' },
  { href: '/staff/portal/chat', label: 'Team chat', note: 'Everyone, groups and one-to-one' },
  { href: '/staff/portal/leave', label: 'Leave', note: 'Ask for time off, see what was approved' },
  { href: '/staff/portal/availability', label: "When I can't work", note: 'So you are not rostered or offered those times' },
  { href: '/staff/portal/documents', label: 'Certificates', note: 'RSA, food safety, first aid' },
  { href: '/staff/portal/handbook', label: 'Handbook', note: 'How things are done here, what to read, and papers to bring' },
  { href: '/staff/portal/checkins', label: 'Check-ins and goals', note: 'What your manager has shared with you' },
  { href: '/staff/portal/training', label: 'Training', note: 'Courses and quizzes' },
]
const MANAGE = { href: '/staff/manage', label: 'Manage', note: 'What the owner has asked you to look after' }
export default function MorePage() {
  // Shown only to someone the owner has given a job to. The page and every route behind it check again.
  const [manages, setManages] = useState(false), links = manages ? [MANAGE, ...LINKS] : LINKS
  useEffect(() => { fetch('/api/staff/manage').then(async r => { if (r.ok) setManages(((await r.json()) as { permissions: unknown[] }).permissions.length > 0) }).catch(() => undefined) }, [])
  return (
    <div>
      <PageTop title="More" />
      <Card style={{ padding: '2px 16px' }}>
        {links.map((l, i) => <Link key={l.href} href={l.href} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 66, textDecoration: 'none', borderTop: i ? '1px solid ' + T.line : 'none' }}><span><b style={{ display: 'block', fontSize: 16, fontWeight: 600, color: T.ink }}>{l.label}</b><span style={{ fontSize: 14, color: T.muted }}>{l.note}</span></span><span aria-hidden="true" style={{ color: T.muted, fontSize: 20 }}>›</span></Link>)}
      </Card>
      <CalendarCard />
      <TabletPin />
      <div style={{ marginTop: 18 }}><InstallCard always /></div>
    </div>
  )
}
