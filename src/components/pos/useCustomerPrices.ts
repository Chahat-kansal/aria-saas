'use client'
/**
 * M107 — the till charges the prices the owner set for a customer, a group, members, or for everyone for a while. In a shop with none this does nothing:
 * no request, no state, no field on a line. The rules come with the item list, so they are kept for a till with no signal too.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { reprice, repriceWords, type CartPrice, type PriceRules, type Standing } from '@/lib/pos/customer-price'

interface Who { id: string; name: string }
export function useCustomerPrices<T extends CartPrice>(o: { cart: T[]; setCart: (c: T[]) => void; customer: Who | null; load: (customerId: string) => Promise<Response>; say: (text: string) => void; /** Where this till is, for a price at one outlet only. */ outlet?: string | null }) {
  const [rules, setRules] = useState<PriceRules | null>(null)
  const [standing, setStanding] = useState<(Standing & { id: string }) | null>(null)
  const had = useRef(false), last = useRef<string | null>(null), now = useRef(o)
  now.current = o
  const take = useCallback((d: { price_rules?: PriceRules | null; price_rules_unread?: boolean }) => {
    if (d.price_rules_unread) return // not read is not "none": keep what is here
    const r = d.price_rules ?? null
    if (!r && !had.current) return
    had.current = !!r
    setRules(was => (JSON.stringify(was) === JSON.stringify(r) ? was : r))
  }, [])
  const id = o.customer?.id ?? null, on = !!rules
  useEffect(() => {
    if (!on || !id) return
    let gone = false
    now.current.load(id).then(async r => { if (!r.ok) throw new Error(String(r.status)); const d = await r.json() as { standing: Standing }; if (!gone) setStanding({ ...d.standing, id }) })
      .catch(() => { if (!gone) now.current.say('No connection, so this customer’s own price could not be checked. The normal price is charged.') })
    return () => { gone = true }
  }, [on, id])
  const who = standing && standing.id === id ? standing : null
  const { cart, outlet } = o
  useEffect(() => {
    if (!rules && !cart.some(l => l.price_base !== undefined)) return
    const next = reprice(cart, rules, who, { outlet }), key = who?.id ?? null
    // Words only when the customer changed; an item rung up afterwards just has its price.
    if (key !== last.current && (key || !id)) { const words = repriceWords(cart, next, key ? now.current.customer?.name ?? null : null); last.current = key; if (words) now.current.say(words) }
    if (next !== cart) now.current.setCart(next)
  }, [cart, rules, who, id, outlet])
  return {
    take,
    /** Some price depends on who is buying, so the till has to be able to say who it is. */
    forSomebody: !!rules && (!!rules.member || rules.groups.length > 0 || rules.lists.length > 0),
    /** A promotion does not come off an item at a special price, unless the owner allowed it. */
    alone: (l: T): boolean => l.price_base !== undefined && !rules?.stack,
    /** What a price typed by staff leaves on the line. */
    typed: (): Pick<CartPrice, 'price_typed' | 'price_base' | 'price_why' | 'price_kind'> => (on ? { price_typed: true, price_base: undefined, price_why: undefined, price_kind: undefined } : {}),
  }
}
