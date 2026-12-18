'use client'
import { useEffect } from 'react'

// SCAM-3 — tells the server "the owner's account is in use from this browser", once per browser
// session. The server decides whether that is a new device/region and, if so, raises a
// "Was this you?" card to the owner. Fire-and-forget: never blocks, never shows UI here.
const FLAG = 'aria_sign_in_seen'

export default function SignInWatchBeacon() {
  useEffect(() => {
    try {
      if (sessionStorage.getItem(FLAG)) return
      sessionStorage.setItem(FLAG, '1')
    } catch { /* storage blocked — still send once for this mount */ }
    fetch('/api/security/session-seen', { method: 'POST' }).catch(() => {})
  }, [])
  return null
}
