'use client'
/** Dresses every POS page behind the till in the shop's colours while a till design is picked. The pages themselves are not changed: see look-paint.ts. */
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useTillChoice } from '@/lib/pos/till-design'
import { wearsShop } from './words'
import { startPainting } from '@/lib/ui/look-paint'

export default function ShopLook() {
  const path = usePathname(), choice = useTillChoice(), on = !!choice && wearsShop(path)
  useEffect(() => {
    if (!on) return
    const root = document.documentElement; root.dataset.look = 'next'; root.dataset.shop = 'on'
    const stop = startPainting()
    return () => { stop(); delete root.dataset.look; delete root.dataset.shop }
  }, [on])
  return null
}
