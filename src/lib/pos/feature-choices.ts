'use client'
import { useEffect, useState } from 'react'
import { rememberAlcoholHours } from '@/lib/licence/alcohol'
import { businessType, readFeatureChoices, type BusinessType, type FeatureChoices } from '@/lib/industry/business-type'

/**
 * POS-1 — what the open till knows about the business's own switches and whether its type is still missing.
 * It arrives with the item list (/api/pos/products), so it is fresh whenever the items are: at open, on a
 * change of shop, and every five minutes. Kept outside the page so the page's own state list does not grow.
 */
let choices: FeatureChoices = {}
let missing = false
let kind: BusinessType = 'retail'
const listeners = new Set<() => void>()
const same = (a: FeatureChoices, b: FeatureChoices) => JSON.stringify(a) === JSON.stringify(b)

export function rememberKind(answer: { pos_features?: unknown; business_type_missing?: unknown; business_type?: string | null; business_subtype?: string | null; alcohol_hours?: unknown; business_timezone?: string | null } | null | undefined) {
  rememberAlcoholHours(answer) // M224 — the licence hours come with the items too, so the till has them with no signal
  const next = readFeatureChoices({ pos_features: answer?.pos_features }), nowMissing = answer?.business_type_missing === true
  const nowKind = businessType(answer?.business_type, answer?.business_subtype)
  if (same(next, choices) && nowMissing === missing && nowKind === kind) return
  choices = next; missing = nowMissing; kind = nowKind
  listeners.forEach(l => l())
}
function useKind<T>(read: () => T): T {
  const [v, set] = useState<T>(read)
  useEffect(() => { set(read()); const l = () => set(read()); listeners.add(l); return () => { listeners.delete(l) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return v
}
export const useFeatureChoices = (): FeatureChoices => useKind(() => choices)
export const useTypeMissing = (): boolean => useKind(() => missing)
/** The kind of business the open till is serving. General retail until the till has loaded. */
export const useBusinessKind = (): BusinessType => useKind(() => kind)
