'use client'
/** TEAM-5 — above a week Aria drafted: when, whether it still needs the owner, and each gap with its reason. Nothing on a week made by hand. */
import { useState } from 'react'
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import type { BuildGap } from '@/lib/staff/auto-roster'

interface Built { week: string; at: string; how: 'auto' | 'asked'; gaps: BuildGap[]; warnings: string[]; held: string | null; published_by_aria: boolean }
const muted = 'var(--text-secondary, #A8B5A8)', when = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
export default function AriaBuilt({ week, site, published }: { week: string; site: string | null; published: boolean }) {
  const b = useRead<{ built: Built | null }>(`/api/staff/roster/auto?week=${week}${site ? `&outlet_id=${site}` : ''}`, { what: 'what Aria built', quiet: true }).data?.built, [open, setOpen] = useState(false)
  if (!b) return null
  const n = b.gaps.length
  return <section aria-label="What Aria built" style={{ margin: '0 0 4px', padding: '12px 14px', borderRadius: 12, background: 'var(--team-accent-soft, rgba(127,184,151,0.08))', border: '1px solid var(--team-line, rgba(127,184,151,0.25))', color: 'var(--text-primary, #E8EDE7)', fontSize: 14.5, lineHeight: 1.5 }}>
    <b>{b.published_by_aria ? 'Aria built and published this week' : b.how === 'auto' ? 'Aria built this week by itself' : 'Aria drafted this week'}</b>, {new Date(b.at).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}. {published ? '' : 'Your staff see it when you publish. '}Tap a shift to see why it is there.
    {b.held && !published && <p style={{ margin: '6px 0 0', color: 'var(--team-warn, #F2C078)' }}>It did not publish by itself. {b.held}</p>}
    <p style={{ margin: '6px 0 0' }}>{n ? <><b style={{ color: 'var(--team-warn, #F2C078)' }}>{n} {n === 1 ? 'gap' : 'gaps'}</b> when it was drafted.</> : 'No gaps when it was drafted.'}{(n > 0 || b.warnings.length > 0) && <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} style={{ minHeight: 44, padding: '0 10px', background: 'none', border: 'none', color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}>{open ? 'Hide' : 'See why'}</button>}</p>
    {open && <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{b.gaps.map((g, i) => <li key={i} style={{ padding: '8px 0', borderTop: '1px solid var(--team-line, rgba(127,184,151,0.2))' }}><b>{when(g.date)}, {g.from} to {g.to}</b><span style={{ display: 'block', color: muted }}>{g.why}</span></li>)}{b.warnings.filter(w => !b.gaps.some(g => w.startsWith(when(g.date).replace(',', '')))).map((w, i) => <li key={'w' + i} style={{ padding: '8px 0', borderTop: '1px solid var(--team-line, rgba(127,184,151,0.2))', color: muted }}>{w}</li>)}</ul>}
    <Link href="/dashboard/staff/rules?tab=build" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, color: 'var(--team-accent, #9AD0B2)' }}>How Aria builds the week</Link>
  </section>
}
