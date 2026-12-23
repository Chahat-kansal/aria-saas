'use client'
import { useEffect, useState } from 'react'
import { readFeatureChoices, type FeatureChoices } from '@/lib/industry/business-type'

/**
 * POS-1 — what the open till knows about the business's own switches and whether its type is still missing.
 * It arrives with the item list (/api/pos/products), so it is fresh whenever the items are: at open, on a
 * change of shop, and every five minutes. Kept outside the page so the page's own state list does not grow.
 */
let choices: FeatureChoices = {}
let missing = false
const listeners = new Set<() => void>()
const same = (a: FeatureChoices, b: FeatureChoices) => JSON.stringify(a) === JSON.stringify(b)

export function rememberKind(answer: { pos_features?: unknown; business_type_missing?: unknown } | null | undefined) {
  const next = readFeatureChoices({ pos_features: answer?.pos_features }), nowMissing = answer?.business_type_missing === true
  if (same(next, choices) && nowMissing === missing) return
  choices = next; missing = nowMissing
  listeners.forEach(l => l())
}
function useKind<T>(read: () => T): T {
  const [v, set] = useState<T>(read)
  useEffect(() => { set(read()); const l = () => set(read()); listeners.add(l); return () => { listeners.delete(l) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return v
}
export const useFeatureChoices = (): FeatureChoices => useKind(() => choices)
export const useTypeMissing = (): boolean => useKind(() => missing)
