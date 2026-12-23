'use client'
/** POS-2 — scale labels at the till. Works from what the till already holds, so a scan never waits on the network. */
import { useCallback, useRef } from 'react'
import { DEFAULT_LABELS, readLabelFormat, scanLabel, type LabelProduct } from '@/lib/pos/scale-label'

export function useScaleLabels() {
  // A ref: the till's key listener is made once per product list, and the setting may arrive after it.
  const format = useRef(DEFAULT_LABELS)
  const take = useCallback((policies: unknown) => { format.current = readLabelFormat(policies) }, [])
  /** True when the scan was one of this shop's labels, whether or not it could be rung up. Ask only after an exact match failed. */
  const handle = useCallback(<P extends LabelProduct>(code: string, products: P[], ring: (p: P) => void, say: (text: string) => void): boolean => {
    const r = scanLabel(code, products, format.current)
    if (!r) return false
    if ('error' in r) say(r.error); else ring(r.product)
    return true
  }, [])
  return { take, handle }
}
