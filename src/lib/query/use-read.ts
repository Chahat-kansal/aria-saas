'use client'
import { useCallback, useContext, useEffect, useRef } from 'react'
import { CancelledError, QueryClientContext, useQuery } from '@tanstack/react-query'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { onDataChanged } from './changed'
import { readQuery, runRead, worthAnotherTry, type ReadOptions } from './client'

export interface Read<T> {
  data: T | undefined
  /** The sentence to show. Set even when older data is still on screen. */
  error: string | null
  /** Nothing to show yet. */
  loading: boolean
  /** Signed out, or asked too often: do not ask another address instead. */
  refused: boolean
  /** The server was not reached, or took too long. */
  lost: boolean
  /** When the answer on screen was read. Changes on every read, even when the answer is the same. */
  at: number
  /** Ask the server again now, whatever is kept. */
  reload: () => Promise<void>
}

/** Read for a screen. `url` null means "not yet". Two parts of a page asking for one address send one request. */
export function useRead<T>(url: string | null, o: ReadOptions & { every?: number } = {}): Read<T> {
  const businessId = useBusiness()?.id ?? null, on = !!businessId && !!url
  const q = useQuery({
    ...readQuery<T>(businessId ?? '-', url ?? '-', o), enabled: on, refetchInterval: o.every ?? false,
    ...(o.costly ? { retry: false } : { retry: (n: number, e: unknown) => n < 2 && worthAnotherTry(e) }),
  })
  const { refetch } = q
  const reload = useCallback(async () => { await refetch({ cancelRefetch: true }) }, [refetch])
  return { data: q.data, error: q.error ? (q.error as Error).message : null, loading: q.data === undefined && !q.error, refused: [401, 429].includes((q.error as { status?: number } | null)?.status ?? 0), lost: [0, 408].includes((q.error as { status?: number } | null)?.status ?? -1), at: q.dataUpdatedAt, reload }
}

/** For a page whose own load() builds its screen from several answers. Same cache, same keys. `fresh` goes to the server whatever is kept. */
export function useReader(): <T>(url: string, o?: ReadOptions & { fresh?: boolean }) => Promise<T> {
  // A few owner cards are also drawn outside the dashboard, where there is no cache: there a read is simply a read.
  const client = useContext(QueryClientContext), businessId = useBusiness()?.id ?? '-'
  const now = useRef(businessId); now.current = businessId
  return useCallback(async <T,>(url: string, o: ReadOptions & { fresh?: boolean } = {}): Promise<T> => {
    if (!client) return runRead<T>(url, o)
    const ask = () => client.fetchQuery({ ...readQuery<T>(businessId, url, o), ...(o.fresh ? { staleTime: 0 } : {}), retry: (n: number, e: unknown) => !o.costly && n < 2 && worthAnotherTry(e) })
    try { return await ask() } catch (e) {
      // Something was saved while this was on its way, so its answer was dropped: ask for the new one.
      if (e instanceof CancelledError && now.current === businessId) return ask()
      throw e
    }
  }, [client, businessId])
}

/** Run `load` again when anything is saved anywhere on the page, or when the owner comes back to the app. For pages that use useReader. */
export function useOnDataChanged(load: () => void): void {
  const latest = useRef(load); latest.current = load
  useEffect(() => {
    let left = 0
    const back = () => { if (document.visibilityState === 'hidden') { left = Date.now(); return } if (left && Date.now() - left > 10_000) { left = 0; latest.current() } }
    document.addEventListener('visibilitychange', back)
    const off = onDataChanged(() => latest.current())
    return () => { off(); document.removeEventListener('visibilitychange', back) }
  }, [])
}

/**
 * Fill a form from the server, and fill it again when a newer answer arrives, but only while nobody has typed in it.
 * Without the second half a form opened on a kept answer would save the old values back over the new ones.
 */
export function useFill<F>(server: F | null, form: F, fill: (f: F) => void): void {
  const last = useRef<string | null>(null), now = JSON.stringify(form), next = server ? JSON.stringify(server) : null
  const apply = useRef(fill); apply.current = fill
  useEffect(() => {
    if (next === null || (last.current !== null && last.current !== now)) return
    if (next !== now) apply.current(JSON.parse(next) as F)
    last.current = next
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new answer fills it; typing does not
  }, [next])
}
