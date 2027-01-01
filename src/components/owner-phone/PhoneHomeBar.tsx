'use client'
import './phone.css'
import { useEffect, useLayoutEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import type { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types'
import { arrived, barGesture } from '@/lib/owner-phone/windows'

/** Set by the phone's home screen for this tab only, so a desktop dashboard never sees the strip. */
export const PHONE_KEY = 'aria_phone_slug'

/** Fetch the whole page ahead, not only its frame, so it is there when the movement ends. */
export const ready = (r: ReturnType<typeof useRouter>, href: string) => r.prefetch(href, { kind: 'full' as PrefetchKind })

/** ARIA-PHONE-1 — on every Aria page opened from the phone. Tap or flick up: home. Hold half way: everything that is open. Slide left: the last app. */
export function PhoneHomeBar() {
  const path = usePathname() ?? ''
  const router = useRouter()
  const [slug, setSlug] = useState<string | null>(null)
  const show = !!slug && !/^\/owner\/[^/]+\/phone\/?$/.test(path)
  const phone = '/owner/' + encodeURIComponent(slug ?? '') + '/phone'

  useLayoutEffect(() => { try { setSlug(sessionStorage.getItem(PHONE_KEY)) } catch { /* no storage: no strip */ } }, [path])
  useLayoutEffect(() => {
    if (!show) return
    document.documentElement.setAttribute('data-aria-phone', '')
    arrived()
    return () => document.documentElement.removeAttribute('data-aria-phone')
  }, [show, path])
  // the home screen is ready before it is asked for
  useEffect(() => { if (show) ready(router, phone) }, [show, phone, router])

  if (!show) return null
  // The owner app's tabs sit at the end of the page, so the page ends above the strip. The dashboard is shortened in phone.css instead.
  return <>{path.startsWith('/owner/') && <div className="ap-bar-gap" aria-hidden="true" />}<button type="button" className="ap-bar" aria-label="Back to the phone home screen"
    onPointerDown={e => { if (e.button === 0) barGesture(e.nativeEvent, e.currentTarget, { home: () => router.push(phone), to: href => router.push(href) }) }}
    onClick={e => { if (e.detail === 0) router.push(phone) }} /></>
}
