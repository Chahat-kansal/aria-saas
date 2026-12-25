'use client'
/** EXTERNAL-LINKS — what every page under /[slug] needs to know about the venue, without asking for it on each page. */
import { createContext, useContext } from 'react'
import { shopWords, type ShopWords } from '@/lib/public/shop-words'

export type VenueFacts = { name: string; words: ShopWords; bookings: boolean }
const Ctx = createContext<VenueFacts>({ name: '', words: shopWords(null), bookings: false })

export function VenueProvider({ value, children }: { value: VenueFacts; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
export const useVenue = () => useContext(Ctx)
