'use client'
// AUTH-HARDEN-1 P3 — one client handler for every step-up-gated route. `stepUpFetch` behaves like
// fetch; when the route answers 428 { error: 'step_up_required' } it opens the (single) StepUpSheet,
// and on success repeats the SAME request once with the token in the x-aria-stepup header. Cancel
// returns the original 428 response so the caller's existing error path runs unchanged.
import { useCallback, useRef, useState, type ReactNode } from 'react'
import { StepUpSheet } from '@/components/owner-app/StepUpSheet'
import { STEPUP_HEADER } from '@/lib/auth/step-up-header'
import { dataChanged } from '@/lib/query/changed'

export function useStepUp(reason: string): { stepUpFetch: (url: string, init?: RequestInit) => Promise<Response>; sheet: ReactNode } {
  const [open, setOpen] = useState(false)
  const resolver = useRef<((token: string | null) => void) | null>(null)

  const askForToken = useCallback(() => new Promise<string | null>(resolve => {
    resolver.current = resolve
    setOpen(true)
  }), [])

  const finish = useCallback((token: string | null) => {
    setOpen(false)
    const r = resolver.current
    resolver.current = null
    r?.(token)
  }, [])

  const stepUpFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    // M23 — a yes to a change tells every open screen to read again, as saveFetch does.
    const told = async (r: Response) => { if (r.ok && (init.method ?? 'GET').toUpperCase() !== 'GET') await dataChanged(); return r }
    const first = await fetch(url, init)
    if (first.status !== 428) return told(first)
    const token = await askForToken()
    if (!token) return first
    const headers = new Headers(init.headers)
    headers.set(STEPUP_HEADER, token)
    return told(await fetch(url, { ...init, headers }))
  }, [askForToken])

  const sheet = open
    ? <StepUpSheet reason={reason} onCancel={() => finish(null)} onVerified={t => finish(t)} />
    : null

  return { stepUpFetch, sheet }
}
