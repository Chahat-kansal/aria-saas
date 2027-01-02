'use client'
import './phone.css'
import './gloss.css'
import { useEffect, useLayoutEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'

/** Set by the phone's home screen for this tab only, so a desktop dashboard never sees the strip. */
export const PHONE_KEY = 'aria_phone_slug'

/** ARIA-PHONE-1 — on an Aria page that fills the whole tab (a notification opened it): tap to go to the home screen. Apps opened from the home screen are windows with a bar of their own. */
export function PhoneHomeBar() {
  const path = usePathname() ?? ''
  const router = useRouter()
  const [slug, setSlug] = useState<string | null>(null)
  const show = !!slug && !/^\/owner\/[^/]+\/phone\/?$/.test(path)
  const phone = '/owner/' + encodeURIComponent(slug ?? '') + '/phone'

  useLayoutEffect(() => { try { setSlug(window.self === window.top ? sessionStorage.getItem(PHONE_KEY) : null) } catch { /* no storage: no strip */ } }, [path])
  useEffect(() => {
    if (!show) return
    document.documentElement.setAttribute('data-aria-phone', '')
    return () => document.documentElement.removeAttribute('data-aria-phone')
  }, [show])

  if (!show) return null
  // The owner app's tabs sit at the end of the page, so the page ends above the strip. The dashboard is shortened in phone.css instead.
  return <>{path.startsWith('/owner/') && <div className="ap-bar-gap" aria-hidden="true" />}<button type="button" className="ap-bar" aria-label="Back to the phone home screen" onClick={() => router.push(phone)} /></>
}
