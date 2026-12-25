'use client'
/** The shop pages: on when this device picked a till design. Each page can also show its plain list, and remembers which. */
import { useEffect, useState } from 'react'
import { useTillChoice } from '@/lib/pos/till-design'

export function useShopView(page: string): [picture: boolean, set: (on: boolean) => void, shop: boolean] {
  const shop = !!useTillChoice(), key = 'aria_shop_view:' + page
  const [on, show] = useState(true)
  useEffect(() => { try { show(localStorage.getItem(key) !== 'list') } catch { /* private window: the picture */ } }, [key])
  return [shop && on, v => { show(v); try { localStorage.setItem(key, v ? 'shop' : 'list') } catch { /* until this tab closes */ } }, shop]
}
