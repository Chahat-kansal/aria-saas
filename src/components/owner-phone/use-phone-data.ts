'use client'
/** ARIA-PHONE-2 — what the phone knows about the shop. The same routes the Today, Decisions and Jobs tabs read; nothing is worked out here. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import type { OwnerDecision } from '@/lib/owner-app/decisions'
import type { OwnerJob } from '@/lib/owner-app/jobs'
import type { PhoneActions, TileData } from '@/lib/owner-app/phone-data'
import { readable } from '@/lib/owner-phone/live'
import { useReader } from '@/lib/query/use-read'

export interface Today { sales: number; covers: number; labour_pct: number; labour_known?: boolean; active_staff_names: string[]; waiting_count: number; handled_today?: number; _cached_at?: string }
interface Snap { today: Today | null; todayFailed: boolean; decisions: OwnerDecision[]; counts: Record<string, number>; queueFailed: boolean; /** The list has been read at least once. */ queueRead: boolean; running: OwnerJob[]; done: OwnerJob[]; tile: TileData | null; acts: PhoneActions | null; disabled: string[] }
const NONE: Snap = { today: null, todayFailed: false, decisions: [], counts: {}, queueFailed: false, queueRead: false, running: [], done: [], tile: null, acts: null, disabled: [] }
/** The last answers, so coming home shows the phone as it was and not an empty one filling up. One person and one shop at a time, in memory only. */
let kept: { who: string; snap: Snap } | null = null

export function usePhoneData(businessId: string, isOwner: boolean, covered = false) {
  const who = businessId + (isOwner ? ':owner' : ':member')
  const [s, setS] = useState<Snap>(() => (typeof window !== 'undefined' && kept?.who === who ? kept.snap : NONE))
  const put = useCallback((p: Partial<Snap>) => setS(o => { const n = { ...o, ...p }; kept = { who, snap: n }; return n }), [who])
  const ask = useReader(), slow = useRef(0)
  const load = useCallback(async (all = false) => {
    const q = '?business_id=' + businessId, o = { fresh: true }
    const get = <T,>(u: string, ok: (v: T) => Partial<Snap>, bad: Partial<Snap> = {}, more = '') => ask<T>('/api/owner/' + u + q + more, o).then(v => put(ok(v)), () => put(bad))
    const jobs = [
      get<Today>('today', v => ({ today: v, todayFailed: false }), { todayFailed: true }),
      get<{ decisions?: OwnerDecision[]; counts?: Record<string, number> }>('decisions', v => ({ decisions: (v.decisions ?? []).map(readable), counts: v.counts ?? {}, queueFailed: false, queueRead: true }), { queueFailed: true }),
      get<{ running?: OwnerJob[]; done_today?: OwnerJob[] }>('jobs', v => ({ running: v.running ?? [], done: v.done_today ?? [] })),
    ]
    // these move slowly, so they are read every few minutes and not every minute
    if (all || Date.now() - slow.current > 4 * 60_000) {
      slow.current = Date.now()
      jobs.push(get<PhoneActions>('phone-actions', v => ({ acts: v }), { acts: null }))
      if (isOwner) jobs.push(get<TileData>('tile', v => ({ tile: v }), { tile: null }, '&days=1'))
    }
    await Promise.all(jobs)
  }, [businessId, isOwner, ask, put])
  const busy = s.running.length > 0
  useEffect(() => {
    if (covered) return // an app is on top: read again on the way home
    void load()
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, busy ? 10_000 : 60_000)
    const back = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', back)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', back) }
  }, [load, busy, covered])
  useEffect(() => {
    if (!isOwner) return
    ask<{ disabled?: string[] }>('/api/features/disabled').then(j => put({ disabled: Array.isArray(j.disabled) ? j.disabled : [] })).catch(() => undefined)
  }, [isOwner, ask, put])

  /** Approve or decline without opening it. 'ask' means it needs the owner's PIN or a closer look, so the full sheet must be opened. */
  const decide = useCallback(async (d: OwnerDecision, action: 'approve' | 'decline'): Promise<'done' | 'ask' | string> => {
    const r = await saveFetch('/api/owner/decisions', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, id: d.id, action, shown: d.print }) })
    const j = await r.json().catch(() => ({})) as { error?: string; changed?: boolean; already?: boolean; reward_window_result?: { ok?: boolean; message?: string } }
    if (r.status === 428) return 'ask'
    // it changed since it was drawn here, or something like it was done already: the full card shows what is different and asks again
    if (r.status === 409 && (j.changed || j.already)) { void load(); return 'ask' }
    if (!r.ok) return j.error ?? 'That did not go through. Nothing was changed.'
    void load()
    return j.reward_window_result?.ok === false ? j.reward_window_result.message ?? 'Approved, but it was not carried out.' : 'done'
  }, [businessId, load])
  return { ...s, load, decide, ask }
}
