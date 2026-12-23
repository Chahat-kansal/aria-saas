'use client'
/**
 * TEAM-2 — the phone's own front camera, opened straight from a tap, for the optional photo at the clock. It is here because this folder is
 * the one place a native file input may live. It is deliberately NOT <CatchInput>: a clock photo must be taken now, so there is no
 * tray, no gallery choice offered by us, no paste and no drop onto the page. Drawn only as a hidden control.
 */
import { forwardRef } from 'react'
export const CameraInput = forwardRef<HTMLInputElement, { onPhoto: (f: File | null) => void }>(function CameraInput({ onPhoto }, ref) {
  return <input ref={ref} type="file" accept="image/*" capture="user" hidden aria-hidden="true" tabIndex={-1} onChange={e => onPhoto(e.target.files?.[0] ?? null)} />
})
