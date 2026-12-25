'use client'
/** TEAM-7 (bars 22, 23) — one person's timecard: /dashboard/staff/timecard?staff=<id>&week=<Monday>. Opened from Timesheets and from the roster, so it is not in the menu itself. */
import { useEffect, useState } from 'react'
import { Timecard } from '@/components/staff/Timecard'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { venueMonday } from '@/lib/staff/schedule-week'

export default function TimecardPage() {
  const { business } = useBusinessContext()
  const tz = (business as unknown as { timezone?: string | null } | null)?.timezone ?? null
  const [at, setAt] = useState<{ staff: string | null; week: string } | null>(null)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), w = q.get('week')
    setAt({ staff: q.get('staff') || q.get('person'), week: w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? w : venueMonday(tz, new Date()) })
  }, [tz])
  if (!at) return null
  if (!at.staff) return <div className="m-pad" style={{ padding: 24, color: 'var(--text-primary,#E8EDE7)', fontSize: 15 }}>No person was named. <a href={`/dashboard/staff/timesheets?week=${at.week}`} style={{ color: 'var(--team-accent, #7FB897)' }}>Open the week&apos;s timesheets</a> and choose someone.</div>
  return <div className="m-pad" style={{ padding: '12px 20px', color: 'var(--text-primary,#E8EDE7)', fontFamily: 'Inter, sans-serif' }}><Timecard staffId={at.staff} week={at.week} /></div>
}
