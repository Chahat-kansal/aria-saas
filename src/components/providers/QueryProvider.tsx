'use client'
import { useEffect, useRef, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { newQueryClient, refreshAll } from '@/lib/query/client'
import { onDataChangedCache } from '@/lib/query/changed'

/**
 * M23 — the one cache for the owner's screens (dashboard and /pos), mounted once, inside BusinessProvider.
 * Emptied when the business changes, when anyone signs out, and when a different person signs in.
 */
export function QueryProvider({ businessId, children }: { businessId: string | null; children: React.ReactNode }) {
  const leaving = useRef(false)
  const [client] = useState(() => newQueryClient({
    // A read answered "not signed in". Some routes say 401 for other reasons, so ask who is signed in before leaving the page.
    onSignedOut: () => {
      if (leaving.current) return
      leaving.current = true
      void supabase.auth.getUser().then(({ data, error }: { data: { user: unknown }; error: { name?: string } | null }) => {
        if (data.user || error?.name === 'AuthRetryableFetchError') { leaving.current = false; return }
        client.clear()
        window.location.assign('/login?redirectTo=' + encodeURIComponent(window.location.pathname))
      }).catch(() => { leaving.current = false })
    },
  }))

  const was = useRef(businessId)
  useEffect(() => {
    if (was.current && was.current !== businessId) client.removeQueries({ predicate: q => q.queryKey[1] !== businessId })
    was.current = businessId
  }, [businessId, client])

  useEffect(() => onDataChangedCache(() => refreshAll(client)), [client])

  useEffect(() => {
    if (!supabase) return // no keys on this machine
    let who: string | null = null
    const { data } = supabase.auth.onAuthStateChange((event: string, session: { user?: { id: string } } | null) => {
      const id = session?.user?.id ?? null
      if (event === 'SIGNED_OUT' || (who && id && who !== id)) client.clear()
      if (id) who = id
    })
    return () => data.subscription.unsubscribe()
  }, [client])

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
