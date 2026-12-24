/**
 * EXTERNAL-LINKS — the words a customer page uses, by kind of business. "Menu", "table", "extra hot" and a coffee
 * cup are right in a café and wrong in a bottle shop. Built on the one list of business types; pure, client-safe.
 */
import { businessType } from '@/lib/industry/business-type'

export type ShopWords = {
  food: boolean
  /** The tab and page name. */
  list: string
  browse: string
  find: string
  startTyping: string
  book: string
  bookHint: string
  /** What the shop is doing with an order between "received" and "ready". */
  making: string
  madeBy: string
  thanks: string
  noteHint: string
  orderNoteHint: string
  empty: string
}

const FOOD: ShopWords = {
  food: true, list: 'Menu', browse: 'Browse the menu', find: 'Find a menu item…', startTyping: 'Start typing to search the menu',
  book: 'Book a table', bookHint: 'Reserve a table', making: 'Preparing', madeBy: 'Made fresh by', thanks: 'Enjoy!',
  noteHint: 'E.g. extra hot, no sugar, sauce on the side', orderNoteHint: 'Anything the kitchen should know', empty: 'This menu is being set up. Please check back soon.',
}
const SHOP: ShopWords = {
  food: false, list: 'Shop', browse: 'Browse the shop', find: 'Find a product…', startTyping: 'Start typing to search the shop',
  book: 'Book a time', bookHint: 'Pick a day and a time', making: 'Being packed', madeBy: 'Packed by', thanks: 'Thank you!',
  noteHint: 'E.g. fine with a similar one if this has run out', orderNoteHint: 'Anything the shop should know', empty: 'This shop is being set up. Please check back soon.',
}
const FOOD_TYPES = ['cafe', 'restaurant', 'bakery']

export const shopWords = (industry?: string | null, subtype?: string | null): ShopWords =>
  FOOD_TYPES.includes(businessType(industry, subtype)) ? FOOD : SHOP
