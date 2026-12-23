'use client'

import { forwardRef } from 'react'

/**
 * A photo taken now, with the phone's own camera. Never shown: the screen's own button opens it.
 *
 * It is not a <CatchInput> on purpose. The tray lets a person drop, paste or pick any picture they already have, and
 * the clock-on photo is only worth something if it is taken at that moment. Raw file inputs live in this folder only
 * (catch-sweep.test.ts).
 */
const CameraShot = forwardRef<HTMLInputElement, { onShot: (photo: File | null) => void; facing?: 'user' | 'environment' }>(
  function CameraShot({ onShot, facing = 'user' }, ref) {
    return <input ref={ref} type="file" accept="image/*" capture={facing} hidden aria-hidden="true" tabIndex={-1} onChange={e => onShot(e.target.files?.[0] ?? null)} />
  },
)
export default CameraShot
