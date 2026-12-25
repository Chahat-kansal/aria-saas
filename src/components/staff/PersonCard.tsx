'use client'
/** TEAM-7 — a person at a glance: hover their name, or pick "Week outline" or "Leave balance" from their menu to keep it open. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { dayName, timesOf } from '@/lib/staff/dayline'
import type { DayLineData } from '@/lib/staff/dayline-load'
import type { ShiftEntry } from '@/lib/staff/roster'
import type { Row } from '@/lib/staff/schedule-rows'
import { useRead } from '@/lib/query/use-read'

const KIND: Record<string, string> = { annual: 'Annual', personal: 'Personal or sick', sick: 'Sick', long_service: 'Long service' }
export function useBalance(bid: string | null, id: string | null): string {
  const r = useRead<{ balances: Array<{ staff_member_id: string; leave_type: string; remaining_days: number }> }>(bid && id ? `/api/staff/leave/balances?business_id=${bid}` : null, { what: 'leave balances', quiet: true })
  if (!r.data) return r.error ? 'could not be read' : '…'
  const mine = r.data.balances.filter(b => b.staff_member_id === id)
  return mine.length ? mine.map(b => `${KIND[b.leave_type] ?? b.leave_type}: ${+Number(b.remaining_days).toFixed(1)} days`).join(', ') : 'none set'
}
export const Balance = ({ bid, id }: { bid: string | null; id: string }) => <>Leave balance<small>{useBalance(bid, id)}</small></>

export default function PersonCard({ x, at, pinned, data, days, shifts, phone, bid, onClose }: { x: Row; at: { x: number; y: number }; /** Kept open from the menu, with a close button. */ pinned: boolean; data: DayLineData; days: string[]; shifts: ShiftEntry[]; phone: string | null | undefined; bid: string | null; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ left: number; top: number } | null>(null), p = x.p, balance = useBalance(data.owner ? bid : null, p.id), mine = shifts.filter(s => s.staff_member_id === p.id)
  useLayoutEffect(() => { const b = box.current!.getBoundingClientRect(); setPos({ left: Math.max(8, Math.min(window.innerWidth - b.width - 8, at.x + 8)), top: Math.max(8, Math.min(window.innerHeight - b.height - 8, at.y)) }) }, [at.x, at.y, balance])
  useEffect(() => { if (!pinned) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [pinned, onClose])
  const line = (t: string, v: React.ReactNode) => <p style={{ margin: 0, display: 'flex', gap: 10 }}><span style={{ width: 78, flexShrink: 0, color: 'var(--text-secondary, #A8B5A8)' }}>{t}</span><span style={{ minWidth: 0 }}>{v}</span></p>
  return <>{pinned && <div aria-hidden onPointerDown={onClose} style={{ position: 'fixed', inset: 0, zIndex: 1150 }} />}
    <div ref={box} role={pinned ? 'dialog' : 'tooltip'} aria-label={p.name} data-testid="person-card" data-staff-id={p.id} style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden', zIndex: 1160, width: 296, maxWidth: 'calc(100vw - 16px)', boxSizing: 'border-box', padding: '10px 14px 12px', background: 'var(--team-card, #16211b)', color: 'var(--text-primary, #E8EDE7)', border: '1px solid var(--team-accent, #7FB897)', borderRadius: 12, boxShadow: '0 14px 40px var(--team-shade, rgba(0,0,0,.45))', fontSize: 13.5, lineHeight: 1.5, pointerEvents: pinned ? undefined : 'none' }}>
      <p style={{ margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: 8 }}><b style={{ fontSize: 15, flex: 1 }}>{p.name}</b>{pinned && <button type="button" className="m-tap-ok" aria-label="Close" onClick={onClose} style={{ width: 32, height: 32, border: 'none', background: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>✕</button>}</p>
      {line('Job', `${p.job}${x.cells.type !== 'not recorded' ? `, ${x.cells.type.toLowerCase()}` : ''}`)}{line('Areas', x.areas || 'none this week')}
      {line('Hours', `${x.cells.hours.replace(' h', '')} rostered, ${x.cells.agreed}${x.diff ? `, ${Math.abs(x.diff)} ${x.diff > 0 ? 'over' : 'under'}` : ''}`)}
      {data.owner && line('Phone', phone === undefined ? '…' : phone ? <a href={`tel:${phone}`} style={{ color: 'inherit' }}>{phone}</a> : 'none on file')}{data.owner && line('Leave left', balance)}
      <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--team-line, rgba(232,237,231,.14))' }}>{days.map(d => { const on = mine.filter(s => s.start_time.slice(0, 10) === d), off = data.away.find(a => a.staff_id === p.id && d >= a.from && d <= a.to); return <p key={d} style={{ margin: 0, display: 'flex', gap: 10 }}><span style={{ width: 78, flexShrink: 0, color: 'var(--text-secondary, #A8B5A8)' }}>{dayName(d).slice(0, 3)} {Number(d.slice(8, 10))}</span><span>{[...on.map(s => `${timesOf(s)}${s.area_name ? `, ${s.area_name}` : ''}${s.absent ? ' (absent)' : ''}`), ...(off ? [off.asked ? 'asked for leave' : off.word.toLowerCase()] : [])].join('; ') || <span style={{ color: 'var(--text-secondary, #A8B5A8)' }}>off</span>}</span></p> })}</div>
    </div></>
}
