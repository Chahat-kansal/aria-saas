'use client'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { resolveProductIndustry, type ProductIndustryKind } from './registry'
import { verticalCopy, copyVertical, type VerticalCopy, type CopyVertical } from './vertical-copy'

export function useProductIndustry(): ProductIndustryKind {
  const { business } = useBusinessContext()
  const subtype = business?.industry_subtype ?? null
  const resolved = resolveProductIndustry(business?.industry, subtype)
  if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
    console.debug('[useProductIndustry]', { industry: business?.industry, subtype, resolved })
  }
  return resolved
}

// FIX-ROUND-4B Phase 2 — the wording rail for owner pages (lib/industry/vertical-copy.ts).
// Missing industry = retail, same default as the dashboard.

export function useVerticalCopy(): VerticalCopy & { vertical: CopyVertical } {
  const { business } = useBusinessContext()
  const industry = business?.industry ?? null
  const subtype = business?.industry_subtype ?? null
  return { ...verticalCopy(industry, subtype), vertical: copyVertical(industry, subtype) }
}
