'use client'
import { useState } from 'react'
import { ShopLogo } from '@/components/brand/ShopLogo'
import { CalendarCard } from '@/components/staff-app/CalendarCard'
import { InstallCard } from '@/components/staff-app/Install'
import { fs, Btn, Card, Failed, FIELD, Label, Note, PageTop, Row, Rows, send, T, Title, useLoad } from '@/components/staff-app/ui'
import { LanguagePicker, useWords } from '@/components/staff-app/words'
import type { MoreKey, MoreView } from '@/lib/staff/portal-more'
import { langOf } from '@/lib/staff/portal-lang'
import type { Phrase } from '@/lib/staff/portal-words'

/** TEAM-2 — a person's own PIN for the wall tablet at work. It is kept as a scrambled value; nobody, the owner included, can read it back. */
function TabletPin() {
  const { w } = useWords()
  const [pin, setPin] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const save = async () => { setBusy(true); setMsg(null); const r = await send('/api/staff/portal/kiosk', 'POST', { action: 'my_pin', pin }); setBusy(false); setMsg(r.ok ? { ok: true, text: w('Saved. Use it on the tablet at work.') } : { ok: false, text: r.error }); if (r.ok) setPin('') }
  return (
    <>
      <Title>{w('Tablet PIN')}</Title>
      <Card>
        <p style={{ margin: 0, fontSize: fs(15), color: T.ink, lineHeight: 1.5 }}>{w('If your work has a tablet for clocking in, this is the PIN you type on it. Setting a new one replaces the old one.')}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 10rem' }}><Label text={w('New PIN, 4 to 6 digits')}><input inputMode="numeric" autoComplete="off" type="password" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} style={{ ...FIELD, fontSize: fs(20), letterSpacing: 5 }} /></Label></div>
          <Btn disabled={pin.length < 4} busy={busy} onClick={() => void save()}>{w('Save')}</Btn>
        </div>
        {msg && <Note tone={msg.ok ? 'good' : 'bad'}>{msg.text}</Note>}
      </Card>
    </>
  )
}

/** `when` is the check that says a page has something in it (lib/staff/portal-more.ts). Without one it is always in view. */
const LINKS: Array<{ href: string; label: Phrase; note: Phrase; when?: MoreKey }> = [
  { href: '/staff/portal/details', label: 'My details', note: 'Phone, emergency contact, bank, super and tax' },
  { href: '/staff/portal/leave', label: 'Leave', note: 'Ask for time off, see what was approved' },
  { href: '/staff/portal/availability', label: "When I can't work", note: 'So you are not rostered or offered those times' },
  { href: '/staff/payslips', label: 'My pay slips', note: 'Every pay run you were in' },
  { href: '/staff/portal/ask', label: 'Ask about me', note: 'Shifts, pay, hours and leave, in your own words' },
  { href: '/staff/portal/papers', label: 'My papers', note: 'Paperwork to finish and what you have signed', when: 'papers' },
  { href: '/staff/portal/handbook', label: 'Handbook', note: 'How things are done here, what to read, and papers to bring', when: 'handbook' },
  { href: '/staff/portal/recipes', label: 'Recipes', note: 'How to make it, and what you are signed off on', when: 'recipes' },
  { href: '/staff/portal/documents', label: 'Certificates', note: 'RSA, food safety, first aid', when: 'documents' },
  { href: '/staff/portal/checkins', label: 'Check-ins and goals', note: 'What your manager has shared with you', when: 'checkins' },
  { href: '/staff/portal/training', label: 'Training', note: 'Courses and quizzes', when: 'training' },
  { href: '/staff/portal/messages', label: 'Team chat', note: 'Everyone, groups and one-to-one. It is in your inbox.' },
]
export default function MorePage() {
  const { w } = useWords(), { state, data, reload } = useLoad<MoreView>('/api/staff/portal/more')
  // Shown only to someone the owner has given a job to. The page and every route behind it check again.
  const jobs = useLoad<{ permissions?: unknown[] }>('/api/staff/manage'), manages = (jobs.data?.permissions?.length ?? 0) > 0, [open, setOpen] = useState(false)
  // While it is being checked only the pages everyone uses are drawn, so nothing jumps out of the list. If it could not be checked, all of them are.
  const inUse = (k?: MoreKey) => !k || (data ? data.used[k] !== false : state !== 'loading')
  const shown = LINKS.filter(l => inUse(l.when)), rest = state === 'loading' ? [] : LINKS.filter(l => !inUse(l.when)), pin = inUse('pin')
  const row = (l: (typeof LINKS)[number]) => <Row key={l.href} href={l.href} title={w(l.label)} sub={w(l.note)} />
  return (
    <div>
      {data?.shop?.name && <div data-shop style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}><ShopLogo name={data.shop.name} src={data.shop.logo_url} size={44} /><span style={{ fontFamily: T.display, fontSize: fs(18), fontWeight: 700, color: T.ink, overflowWrap: 'anywhere' }}>{data.shop.name}</span></div>}
      <PageTop title={w('More')} />
      {state === 'failed' && <div style={{ marginBottom: 12 }}><Failed what={w('Which of these you use')} onTry={() => void reload()}>{w('All of them are shown for now.')}</Failed></div>}
      {jobs.state === 'failed' && <div style={{ marginBottom: 12 }}><Failed what={w('What the owner asked you to manage')} onTry={() => void jobs.reload()} /></div>}
      <Rows label={w('More')}>
        {manages && <Row href="/staff/manage" title={w('Manage')} sub={w('What the owner has asked you to look after')} />}
        {shown.map(row)}
      </Rows>
      {(rest.length > 0 || !pin) && state !== 'loading' && <div style={{ marginTop: 12 }}>
        <button type="button" data-everything-else aria-expanded={open} onClick={() => setOpen(o => !o)} style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52, padding: '10px 16px', background: 'none', border: '1px solid ' + T.rim, borderRadius: 14, color: T.ink, fontSize: fs(16), fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', textAlign: 'start' }}>{w('Everything else')}<span aria-hidden="true" style={{ color: T.muted }}>{open ? '−' : '+'}</span></button>
        {open && <div style={{ marginTop: 10 }}><p style={{ margin: '0 0 10px', fontSize: fs(14.5), color: T.muted, lineHeight: 1.45 }}>{w('Nothing in these for you yet. They move up when there is.')}</p>{rest.length > 0 && <Rows label={w('Everything else')}>{rest.map(row)}</Rows>}{!pin && <TabletPin />}</div>}
      </div>}
      <Title>{w('Language')}</Title>
      <Card>
        <LanguagePicker onPick={l => void send('/api/staff/portal/chat', 'POST', { do: 'language', lang: langOf(l).chat })} />
        <p style={{ margin: '10px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>{w('Main pages change to this language. Messages stay as they were written: tap Translate on one to read it in yours.')}</p>
      </Card>
      <CalendarCard />
      {pin && state !== 'loading' && <TabletPin />}
      <div style={{ marginTop: 18 }}><InstallCard always /></div>
    </div>
  )
}
