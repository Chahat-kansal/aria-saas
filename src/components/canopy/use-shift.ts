'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ShiftView } from '@/lib/canopy/shift'
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'

async function send(method: string, url: string, body: unknown): Promise<{ ok: boolean; d: Record<string, unknown> | null }> {
  const r = await saveFetch(url, { inline: true, method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  return { ok: !!r?.ok, d: r ? await r.json().catch(() => null) : null }
}
/** The day, for the whole desktop: one read shared by the bar, the lock screen and Today. */
export function useShift() {
  const [v, setV] = useState<ShiftView | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const read = useReader(), quiet = useRef(false)
  const load = useCallback(async () => {
    try { const d = await read<ShiftView>('/api/canopy/shift', { fresh: true }); if (!quiet.current) { setV(d); setErr('') } } catch (e) {
      const status = (e as { status?: number }).status
      if (status === 401) { window.location.href = '/login?redirectTo=%2Fcanopy'; return }
      setErr(status && status !== 503 ? 'Today couldn’t be read. It will try again in a moment.' : 'No connection. This is the last I saw.')
    }
  }, [read])
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load() }, 30_000), f = () => void load(); window.addEventListener('focus', f); return () => { clearInterval(t); window.removeEventListener('focus', f) } }, [load])
  const run = useCallback(async (f: () => Promise<string | ShiftView>): Promise<boolean> => {
    if (quiet.current) return false
    quiet.current = true; setBusy(true); setErr('')
    const r = await f().catch(() => 'That didn’t go through. Try again.')
    quiet.current = false; setBusy(false)
    if (typeof r === 'string') { await load(); setErr(r); return false }
    setV(r); return true
  }, [load])
  /** An old till that was never counted is still open: the day opens on it, so no starting cash is asked for. */
  const needsFloat = !!v && !v.parts.some(p => p.id === 'till' && p.state === 'look')
  const open = (float: string) => run(async () => {
    if (needsFloat) {
      const amount = float.trim() === '' ? v?.last_float ?? 0 : Number(float)
      if (!Number.isFinite(amount) || amount < 0) return 'Type the cash in the drawer as a number.'
      const t = await send('POST', '/api/pos/sessions', { opening_float: amount })
      if (!t.ok && !/already open/i.test(String(t.d?.error ?? ''))) return 'The till couldn’t be opened, so the shop is still closed. Try again.'
    }
    const r = await send('POST', '/api/canopy/shift', { op: 'open' })
    return r.ok ? r.d as unknown as ShiftView : String(r.d?.error ?? 'No connection, so the shop is still closed.')
  })
  const close = (o: { cash: string; note: string; leave: boolean }) => run(async () => {
    const till = v?.closing?.till
    if (till) {
      if (o.cash.trim() === '' || !Number.isFinite(Number(o.cash)) || Number(o.cash) < 0) return 'Count the cash in the drawer first.'
      const t = await send('PATCH', `/api/pos/sessions?id=${till.id}`, { actual_cash_cents: Math.round(Number(o.cash) * 100), count_includes_float: true })
      if (!t.ok) return String(t.d?.error ?? 'No connection, so the till is still open.')
    }
    const r = await send('POST', '/api/canopy/shift', { op: 'close', note: o.note, leave_bills: o.leave })
    return r.ok ? r.d as unknown as ShiftView : String(r.d?.error ?? 'No connection. The day is still open.')
  })
  return { v, err, busy, setErr, needsFloat, open, close, load }
}
export type ShiftDesk = ReturnType<typeof useShift>
export const money = (n: number) => '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const digits = (s: string) => s.replace(/[^\d.]/g, '')
